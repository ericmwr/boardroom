/**
 * s47 (Assignment 009B): `npm run workroot` end to end on confined fixtures:
 * arguments, preview without mutation, fingerprint, creation confirmed by
 * readiness (R6), duplicates, interruptions, damaged journals and provider
 * isolation. EC-2 only: simulated drive, probe and helper process.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { type Checkpoint, SimulatedCrash } from '../../src/workroot/creation.ts';
import { NODE_JOURNAL_FS } from '../../src/workroot/journal-file.ts';
import { parseWorkRootArgs, runWorkRoot, type WorkRootRunDeps } from '../../tools/workroot/run.ts';
import { REPARSE, REPO_ROOT, SID, WORK_ROOT } from '../readiness/helpers.ts';
import { GROUP, LOCAL_SDDL, type ProductionWorld, productionWorld } from './support/production-world.ts';
import { toRepoPath } from './support/repo-paths.ts';

const FP = '0123456789abcdef';
const CREATE = ['--work-root', WORK_ROOT, '--create', `--confirm=${FP}`];

async function run(x: ProductionWorld, argv: string[], over: Partial<WorkRootRunDeps> = {}): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await runWorkRoot(argv, { stdout: (s) => (out += s), stderr: (s) => (err += s) }, { env: x.input.env, platform: 'win32', homeDir: x.w.profile, nodeVersion: 'v24.0.0', hooks: x.hooks, fingerprint: () => FP, ...over });
  // Nothing personal ever reaches the console.
  for (const t of [out, err]) {
    assert.ok(!t.includes('tester') && !t.includes(x.w.root) && !t.includes(WORK_ROOT), t);
    assert.doesNotMatch(t, /S-1-\d+(-\d+)+|[0-9a-f]{32}/);
  }
  return { code, out, err };
}
const preview = (x: ProductionWorld) => run(x, ['--work-root', WORK_ROOT]);
const host = (x: ProductionWorld): string => x.drive.hostOf(WORK_ROOT);

/** Every folder and file of the world: kind, identity, size, times and content. */
function tree(x: ProductionWorld): string[] {
  return (fs.readdirSync(x.w.root, { recursive: true }) as string[]).sort().map((r) => {
    const p = path.join(x.w.root, r);
    const st = fs.lstatSync(p, { bigint: true });
    return `${r}|${st.isDirectory()}|${st.ino}|${st.size}|${st.mtimeNs}|${st.isFile() ? fs.readFileSync(p, 'latin1') : ''}`;
  });
}

test('S4-C1 arguments: the work root is explicit, creation needs both arguments, nothing unknown or repeated', () => {
  assert.deepEqual(parseWorkRootArgs(['--work-root', 'C:\\X']), { help: false, workRoot: 'C:\\X', create: false, confirm: null });
  assert.deepEqual(parseWorkRootArgs(['--work-root', 'C:\\X', '--create', `--confirm=${FP}`]), { help: false, workRoot: 'C:\\X', create: true, confirm: FP });
  for (const bad of [[], ['--work-root'], ['--work-root', '--create'], ['--work-root', 'a', '--work-root', 'b'], ['--work-root', 'a', '--create'], ['--work-root', 'a', `--confirm=${FP}`], ['--work-root', 'a', '--create', '--confirm=yes'], ['--work-root', 'a', '--create', '--create', `--confirm=${FP}`], ['--work-root', 'a', '--force'], ['a'], ['--help', '--create']]) {
    assert.ok('error' in parseWorkRootArgs(bad), bad.join(' '));
  }
});

test('S4-C2 the preview changes nothing, starts no helper, holds no lock and reports the fingerprint', async () => {
  const x = productionWorld('s47-c2');
  const before = tree(x);
  const r = await preview(x);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /RESULT: CAN BE CREATED/);
  assert.ok(r.out.includes(FP));
  assert.deepEqual(tree(x), before);
  assert.deepEqual(x.started, []);
  assert.deepEqual(await x.locks.provider('writer').probe(), { kind: 'none' });
});

test('S4-C3 creation, confirmed by readiness as R6; a second creation is refused and changes nothing', async () => {
  const x = productionWorld('s47-c3');
  const r = await run(x, CREATE);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /Readiness: work root OK, state R6\./);
  assert.match(r.out, /RESULT: CREATED AND CONFIRMED\. This authorizes no provider\./);
  assert.deepEqual(fs.readdirSync(host(x)).sort(), ['attempts', 'boardroom-work-root.json']);
  const before = tree(x);
  const again = await run(x, CREATE);
  assert.equal(again.code, 3);
  assert.match(again.out, /never created twice/);
  const p = await preview(x);
  assert.equal(p.code, 0);
  assert.match(p.out, /ALREADY CREATED AND COMPLETE/);
  assert.match(p.out, /identity matches the journal: yes/);
  assert.deepEqual(tree(x), before);
  assert.deepEqual(x.started, ['app', 'root']);
});

test('S4-C3b two creations at once: the writer lock lets one through; a creation that lost the race creates nothing', async () => {
  const x = productionWorld('s47-c3b');
  const both = await Promise.all([run(x, CREATE), run(x, CREATE)]);
  assert.deepEqual(both.map((r) => r.code).sort(), [0, 1], both.map((r) => r.out).join('\n'));
  assert.match(both.find((r) => r.code === 1)!.out, /writer-busy/);
  assert.deepEqual(x.started, ['app', 'root']);
  // The other run finished between this run's preview and its transaction.
  const y = productionWorld('s47-c3c');
  let first: Promise<{ code: number }> | null = null;
  const inner = y.hooks.lock!;
  let taken = false;
  const second = await run(y, CREATE, {
    hooks: {
      ...y.hooks,
      lock: (d) => ({
        probe: () => inner(d).probe(),
        tryAcquire: async () => {
          if (!taken) {
            taken = true;
            first = run(y, CREATE);
            await first;
          }
          return inner(d).tryAcquire();
        },
      }),
    },
  });
  assert.equal((await first!).code, 0);
  assert.equal(second.code, 3);
  assert.match(second.out, /never created twice/);
  assert.deepEqual(y.started, ['app', 'root']);
});

test('S4-C4 the fingerprint: another value inspects nothing; a change during the run stops before the first write', async () => {
  const x = productionWorld('s47-c4');
  const before = tree(x);
  let probes = 0;
  const inner = x.hooks.probe!;
  x.hooks.probe = { ...inner, name: inner.name, available: true, probe: (f, s) => (probes++, inner.probe(f, s)) };
  const wrong = await run(x, ['--work-root', WORK_ROOT, '--create', '--confirm=ffffffffffffffff']);
  assert.deepEqual([wrong.code, probes], [3, 0]);
  let n = 0;
  const changed = await run(x, CREATE, { fingerprint: () => (n++ === 0 ? FP : 'ffffffffffffffff') });
  assert.equal(changed.code, 3);
  assert.match(changed.out, /source changed/);
  assert.deepEqual(tree(x), before);
  assert.deepEqual(x.started, []);
});

test('S4-C5 every refusal, in preview and in creation, starts no helper and changes nothing', async (t) => {
  const cases: [string, (x: ProductionWorld) => Partial<WorkRootRunDeps> | void, RegExp, string?][] = [
    ['not Windows', () => ({ platform: 'linux' }), /Windows only/],
    ['another Node.js', () => ({ nodeVersion: 'v22.1.0' }), /Node\.js 24/],
    ['LOCALAPPDATA not set', (x) => ({ env: Object.fromEntries(Object.entries(x.input.env).filter(([k]) => k !== 'LOCALAPPDATA')) }), /LOCALAPPDATA/],
    ['elevated window', (x) => void (x.security.token = { userSid: SID.user, groupSids: [], elevated: true }), /elevated/],
    ['unknown session', (x) => void (x.security.token = null), /session could not be read/],
    ['a creation right for others on Local', (x) => void (x.security.paths[x.loc.anchor] = { sddl: `${LOCAL_SDDL}(A;;0x2;;;${GROUP})` }), /G10/],
    ['a reparse point in the profile chain', (x) => void (x.security.paths[x.w.profile] = { ...REPARSE }), /reparse point/],
    ['a folder already at the work root', (x) => fs.mkdirSync(host(x)), /never adopted/],
    ['a file already at the work root', (x) => fs.writeFileSync(host(x), 'x'), /REFUSED|UNKNOWN/],
    ['V8: a provider instruction file above the work root', (x) => fs.writeFileSync(path.join(x.drive.hostOf('C:\\'), 'CLAUDE.md'), 'synthetic'), /V8/],
    ['another writer is active', (x) => void (x.hooks.lock = () => ({ tryAcquire: async () => ({ kind: 'busy' }), probe: async () => ({ kind: 'active' }) })), /Another work-root creation/],
    ['not an NTFS drive', (x) => void (x.security.volume = { driveType: 'Fixed', driveFormat: 'exFAT' }), /does not qualify/],
  ];
  for (const [name, mod, why] of cases) {
    await t.test(name, async () => {
      const x = productionWorld('s47-c5');
      const over = mod(x) ?? {};
      const before = tree(x);
      for (const argv of [['--work-root', WORK_ROOT], CREATE]) {
        const r = await run(x, argv, over);
        assert.equal(r.code, 3, `${name}: ${r.out}`);
        assert.match(r.out, why);
      }
      assert.deepEqual(tree(x), before);
      assert.deepEqual(x.started, []);
    });
  }
  await t.test('V5: a work root inside the profile, and a path that is not a plain drive path', async () => {
    for (const w of ['relative', '\\\\server\\share\\x', 'C:\\a\\..\\b', 'C:\\Windows\\BoardroomRuntime']) {
      const x = productionWorld('s47-c5v', { workRoot: WORK_ROOT });
      const env = { ...x.input.env, ...(w.startsWith('C:\\Windows') ? { SystemRoot: 'C:\\Windows' } : {}) };
      const r = await run(x, ['--work-root', w], { env });
      assert.equal(r.code, 3, `${w}: ${r.out}`);
      assert.deepEqual(x.started, []);
    }
  });
});

test('S4-C6 the work root appears between the preview and the creation: the transaction refuses it, never adopts it', async () => {
  const x = productionWorld('s47-c6');
  x.hooks.checkpoint = (n) => {
    if (n === 'after-bootstrap') fs.mkdirSync(host(x));
  };
  const r = await run(x, CREATE);
  assert.equal(r.code, 1);
  assert.match(r.out, /REFUSED by the creation itself: not-continuable \(R2/);
  assert.deepEqual(fs.readdirSync(host(x)), []);
  assert.equal(fs.statSync(x.loc.file).size, 0, 'no intent was recorded');
  assert.deepEqual(x.started, ['app']);
});

test('S4-C7 an interruption at every boundary: the next run reports the state, never continues, repairs or removes', async (t) => {
  // Boundary, and what the next preview says: a fresh creation is possible only while no helper can have made the work root.
  const cases: [Checkpoint, 'again' | 'refused' | 'complete', RegExp][] = [
    ['after-bootstrap', 'again', /CAN BE CREATED/],
    ['after-replay', 'again', /CAN BE CREATED/],
    ['after-preflight', 'again', /CAN BE CREATED/],
    ['after-intent', 'again', /CAN BE CREATED/],
    ['after-ready-line', 'again', /CAN BE CREATED/],
    ['after-helper-record', 'refused', /creation-unresolved/],
    ['after-go', 'refused', /creation-unresolved/],
    ['after-result', 'refused', /creation-unresolved/],
    ['after-created', 'refused', /interrupted.*R3a/],
    ['after-c4', 'refused', /interrupted.*R3a/],
    ['after-verified', 'refused', /interrupted.*R3b\/D5/],
    ['after-marker-write', 'refused', /interrupted.*R3b\/D6/],
    ['after-marker', 'refused', /interrupted.*R4\/D10/],
    ['after-attempts', 'refused', /interrupted.*R4\/D11/],
    ['after-ready', 'complete', /ALREADY CREATED AND COMPLETE/],
  ];
  for (const [at, next, why] of cases) {
    await t.test(at, async () => {
      const x = productionWorld('s47-c7');
      x.hooks.checkpoint = (n) => {
        if (n === at) throw new SimulatedCrash(n);
      };
      await assert.rejects(run(x, CREATE), /simulated crash/);
      await x.settle();
      delete x.hooks.checkpoint;
      const before = tree(x);
      const starts = x.started.length;
      const p = await preview(x);
      assert.equal(p.code, next === 'refused' ? 3 : 0, p.out);
      assert.match(p.out, why);
      assert.deepEqual(tree(x), before, 'the preview changes nothing');
      x.hooks.newRootId = () => 'aaaaaaaa-4b5a-4968-8778-695a4b3c2d1e';
      const c = await run(x, CREATE);
      if (next === 'again') {
        assert.equal(c.code, 0, c.out);
        assert.match(c.out, /state R6/);
      } else {
        assert.equal(c.code, 3, c.out);
        assert.deepEqual(tree(x), before, 'nothing continued, repaired or removed');
        assert.equal(x.started.length, starts);
      }
    });
  }
  await t.test('bootstrap: after the Boardroom folder, before the state folder; and after the state folder, before the journal', async () => {
    for (const op of ['mkdir', 'open'] as const) {
      const x = productionWorld('s47-c7b');
      x.hooks.journalFs = { ...NODE_JOURNAL_FS, [op]: () => { throw new SimulatedCrash(op); } };
      const r = await run(x, CREATE);
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /bootstrap-failed/);
      assert.ok(!fs.existsSync(host(x)));
      delete x.hooks.journalFs;
      assert.equal((await run(x, CREATE)).code, 0, 'the private folder left behind is usable');
      assert.deepEqual(x.started, ['app', 'root'], 'the folder was not created twice');
    }
  });
});

test('S4-C8 a recorded failure: another descriptor on the work root is never called complete', async () => {
  const x = productionWorld('s47-c8', { rootSddl: `O:${SID.user}G:${SID.user}D:AI(A;OICIID;FA;;;${SID.user})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)` });
  const r = await run(x, CREATE);
  assert.equal(r.code, 1);
  assert.match(r.out, /NOT CREATED COMPLETELY\. Do not remove/);
  assert.equal((await run(x, CREATE)).code, 3);
});

test('S4-C9 the journal: damaged, foreign or replaced evidence refuses and stays byte for byte', async (t) => {
  const made = async (): Promise<ProductionWorld> => {
    const x = productionWorld('s47-c9');
    assert.equal((await run(x, CREATE)).code, 0);
    return x;
  };
  const cases: [string, (x: ProductionWorld) => void, RegExp][] = [
    ['one changed byte in a complete record', (x) => { const b = fs.readFileSync(x.loc.file); b[20] = b[20]! ^ 1; fs.writeFileSync(x.loc.file, b); }, /CORRUPT/],
    ['an incomplete last record', (x) => fs.truncateSync(x.loc.file, fs.statSync(x.loc.file).size - 5), /TAIL_UNRESOLVED/],
    ['a second hard link', (x) => fs.linkSync(x.loc.file, path.join(x.loc.stateDir, 'second')), /hard-link/],
    ['a journal others may read', (x) => void (x.security.paths[x.loc.file] = { sddl: `O:${SID.user}D:AI(A;ID;FA;;;${SID.user})(A;ID;FR;;;${GROUP})` }), /not-private/],
    ['a journal replaced by a link', (x) => { fs.renameSync(x.loc.file, `${x.loc.file}.moved`); fs.symlinkSync(`${x.loc.file}.moved`, x.loc.file); }, /reparse-point/],
    ['the work root replaced by another folder', (x) => { fs.renameSync(host(x), `${host(x)}-moved`); fs.mkdirSync(host(x)); }, /identity matches the journal: NO/],
    ['the work root gone', (x) => fs.renameSync(host(x), `${host(x)}-moved`), /R7/],
    ['an unexpected entry in the work root', (x) => fs.writeFileSync(path.join(host(x), 'extra'), ''), /D13/],
  ];
  for (const [name, mod, why] of cases) {
    await t.test(name, async (tt) => {
      const x = await made();
      try {
        mod(x);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EPERM') return tt.skip('links need a privilege on this host');
        throw e;
      }
      const before = tree(x);
      for (const argv of [['--work-root', WORK_ROOT], CREATE]) {
        const r = await run(x, argv);
        assert.equal(r.code, 3, r.out);
        assert.match(r.out, why);
      }
      assert.deepEqual(tree(x), before);
    });
  }
});

test('S4-C10 no path to a provider: the command reaches two process starters only, and no provider or application code', () => {
  const seen = new Set<string>();
  const walk = (rel: string): void => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const text = fs.readFileSync(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');
    assert.doesNotMatch(text, /await import\(|require\(/, `${rel}: no dynamic import`);
    for (const m of text.matchAll(/^(?:import|export)(?! type )[^;]*? from '(\.[^']+)'/gm)) walk(toRepoPath(path.posix.join(path.posix.dirname(rel), m[1]!)));
  };
  walk('tools/workroot/run.ts');
  assert.ok(seen.size > 20, 'the walk follows the imports');
  const text = (f: string): string => fs.readFileSync(path.join(REPO_ROOT, ...f.split('/')), 'utf8');
  assert.deepEqual([...seen].filter((f) => /from 'node:(child_process|cluster|worker_threads)'/.test(text(f))).sort(), ['src/readiness/metadata-probe.ts', 'src/workroot/helper-native.ts'], 'Windows PowerShell (read-only probe) and the pinned helper');
  for (const f of seen) assert.doesNotMatch(f, /^src\/(app|server)\/|spawn-attempt|native-s3|^test\//, f);
  const command = text('tools/workroot/run.ts') + text('src/workroot/production.ts') + text('src/workroot/app-folder.ts');
  assert.doesNotMatch(command, /applyInitialization|--init|createTestVariantHelperLauncher|TEST_VARIANT/);
  const scripts = (JSON.parse(text('package.json')) as { scripts: Record<string, string> }).scripts;
  assert.equal(scripts.workroot, 'node tools/workroot/run.ts');
  assert.deepEqual(Object.keys(scripts).filter((k) => k !== 'workroot' && scripts[k]!.includes('workroot')), []);
  // The entry point passes no test hook.
  const main = text('tools/workroot/run.ts').split('const isMain')[1]!;
  assert.doesNotMatch(main, /hooks|fingerprint:/);
});

test('S4-C11 the written recovery procedure: each case is recognizable in the preview, and setting aside makes a new creation possible', async (t) => {
  const interrupted = async (at: Checkpoint): Promise<ProductionWorld> => {
    const x = productionWorld('s47-c11');
    x.hooks.checkpoint = (n) => {
      if (n === at) throw new SimulatedCrash(n);
    };
    await assert.rejects(run(x, CREATE), /simulated crash/);
    await x.settle();
    delete x.hooks.checkpoint;
    x.hooks.newRootId = () => 'aaaaaaaa-4b5a-4968-8778-695a4b3c2d1e';
    return x;
  };
  const state = (x: ProductionWorld): string => path.join(x.w.localAppData, 'Boardroom', 'state');
  await t.test('case A: identity proven; both folders renamed; provider homes untouched', async () => {
    const x = await interrupted('after-marker');
    const homes = path.join(x.w.localAppData, 'Boardroom', 'providers');
    fs.mkdirSync(homes);
    fs.writeFileSync(path.join(homes, 'keep.txt'), 'keep');
    const p = await preview(x);
    assert.match(p.out, /other entries 0/);
    assert.match(p.out, /folder identity matches the journal: yes/);
    assert.deepEqual(fs.readdirSync(state(x)), ['work-root.jsonl']);
    fs.renameSync(host(x), `${host(x)}-set-aside`);
    fs.renameSync(state(x), `${state(x)}-set-aside`);
    assert.match((await preview(x)).out, /RESULT: CAN BE CREATED/);
    const r = await run(x, CREATE);
    assert.match(r.out, /state R6/, r.out);
    assert.deepEqual(x.started, ['app', 'root', 'root'], 'the Boardroom folder was kept');
    assert.equal(fs.readFileSync(path.join(homes, 'keep.txt'), 'utf8'), 'keep');
    assert.ok(fs.existsSync(`${host(x)}-set-aside`));
  });
  await t.test('case B: another folder with the same name, and a folder the journal never recorded', async () => {
    const x = await interrupted('after-marker');
    fs.renameSync(host(x), `${host(x)}-moved`);
    fs.mkdirSync(host(x));
    assert.match((await preview(x)).out, /folder identity matches the journal: NO/);
    const y = await interrupted('after-result');
    assert.match((await preview(y)).out, /folder present[^\n]*\n\s*folder identity matches the journal: not applicable/);
  });
  await t.test('case C: no folder, only a record', async () => {
    const x = await interrupted('after-helper-record');
    const p = await preview(x);
    assert.match(p.out, /creation-unresolved/);
    assert.match(p.out, /folder absent/);
    fs.renameSync(state(x), `${state(x)}-set-aside`);
    assert.match((await preview(x)).out, /RESULT: CAN BE CREATED/);
  });  await t.test('damaged evidence comes before every case (Architect Review 045): the output alone would also fit case B or C', async () => {
    const doc = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'readiness', 'work-root-manual-recovery.md'), 'utf8').replace(/\r\n/g, '\n');
    const at = (t: string): number => {
      assert.ok(doc.includes(t), t);
      return doc.indexOf(t);
    };
    for (const word of ['`journal CORRUPT`', '`TAIL_UNRESOLVED`', '`UNTRUSTED`', '`UNCERTAIN`']) assert.ok(at(word) < at('| Case A |') && at(word) < at('| Case B |') && at(word) < at('| Case C |'), word);
    for (const [when, folder] of [['after-marker', 'present'], ['after-helper-record', 'absent']] as const) {
      const x = await interrupted(when);
      fs.truncateSync(x.loc.file, fs.statSync(x.loc.file).size - 5);
      const p = await preview(x);
      assert.equal(p.code, 3);
      assert.match(p.out, new RegExp(`folder ${folder}`));
      assert.match(p.out, /REFUSED\s+Journal: /, p.out);
      assert.match(p.out, /journal (CORRUPT|TAIL_UNRESOLVED)/, 'the words the first table names');
    }
  });
});
