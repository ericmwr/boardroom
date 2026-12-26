/**
 * AT-44 to AT-50 and AT-56 to AT-59: cloud rehearsal of the Windows attempt verification suite
 * (Assignments 010D, 010D.1). The real runner, case bodies, production attempt code and
 * accepted S3 fixture rules on a simulated drive, probe, helper and launcher.
 * It shows that the suite works and that its claims can fail; it is never
 * Windows evidence.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mock, test } from 'node:test';
import { AttemptFolders } from '../../src/attempts/attempt-folders.ts';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { runSuite } from '../../tools/native-attempts/run.ts';
import { BODIES } from '../native-attempts/cases.ts';
import { AREAS, CASES } from '../native-attempts/inventory.ts';
import { Bench } from '../native-attempts/support/bench.ts';
import type { Platform } from '../native-attempts/support/platform.ts';
import type { SuiteReport } from '../native-attempts/support/report.ts';
import { PHASES } from '../native-attempts/support/timing.ts';
import { type Rehearsal, rehearsal, type RehearsalOptions } from './native-sim/parts.ts';
import { SKIP } from './support.ts';

async function session(o: RehearsalOptions = {}, only?: string[], r: Rehearsal = rehearsal(o)): Promise<{ report: SuiteReport; r: Rehearsal; shared: string | null }> {
  const report = await runSuite(r.parts, { fingerprint: 'f'.repeat(16), log: () => undefined, ...(only !== undefined ? { only } : {}) });
  const dir = path.join(r.parts.outputRoot, fs.readdirSync(r.parts.outputRoot)[0]!);
  return { report, r, shared: fs.existsSync(path.join(dir, 'report.md')) ? fs.readFileSync(path.join(dir, 'report.md'), 'utf8') : null };
}
const outcomes = (r: SuiteReport): string[] => r.cases.map((c) => `${c.id} ${c.evidence === 'not-run' ? 'not-run' : c.outcome}`);
const failedClaims = (r: SuiteReport): string[] => r.cases.flatMap((c) => c.assertions.filter((a) => a.status === 'failed').map((a) => a.id));
const left = (r: Rehearsal): string[] => fs.readdirSync(r.local);

test('AT-44: the whole session passes, decides every claim of all seven areas and leaves nothing', { skip: SKIP }, async () => {
  assert.deepEqual(Object.keys(BODIES).sort(), CASES.map((c) => c.id).sort());
  for (const n of Object.keys(AREAS)) assert.ok(CASES.some((c) => c.claims.some((k) => k.area === Number(n))), `area ${n} has a claim`);
  const ids = CASES.flatMap((c) => c.claims.map((k) => k.id));
  assert.equal(new Set(ids).size, ids.length);

  const { report, r, shared } = await session();
  assert.deepEqual([report.exitCode, report.completion, report.stop], [0, 'PASS', null], JSON.stringify(report.completionReasons));
  assert.ok(report.cases.every((c) => c.assertions.length === CASES.find((d) => d.id === c.id)!.claims.length && c.assertions.every((a) => a.status === 'observed')), JSON.stringify(report.cases.flatMap((c) => c.assertions.filter((a) => a.status !== 'observed'))));
  assert.deepEqual(left(r), []);
  assert.equal(report.fixtures.created, report.fixtures.removed);
  assert.equal(report.timing!.samples, 10);
  assert.ok(PHASES.every((p) => report.timing!.phases[p].worst >= report.timing!.phases[p].typical));
  // Never mistakable for Windows evidence, and shareable.
  assert.equal(report.evidence, 'simulated');
  assert.ok(report.cases.every((c) => c.evidence === 'simulated'));
  assert.match(shared!, /SIMULATED \(cloud rehearsal\)\. This is not Windows evidence/);
  assert.doesNotMatch(shared!, /S-1-5-21|br-ready-|[0-9a-f]{8}-[0-9a-f]{4}-4/);
});

test('AT-45: what the system does not allow or show is reported as not observed, never as a pass of that claim', { skip: SKIP }, async () => {
  const real = fs.symlinkSync;
  const m = mock.method(fs, 'symlinkSync', (to: string, at: string, type?: 'junction') => (type === 'junction' ? real(to, at, type) : assert.fail(Object.assign(new Error('EPERM'), { code: 'EPERM' }))));
  try {
    const { report } = await session({ deletion: 'posix' }, ['NA-03', 'NA-04']);
    assert.equal(report.exitCode, 0, JSON.stringify(report.completionReasons));
    const open = report.cases.flatMap((c) => c.assertions.filter((a) => a.status === 'not-observed').map((a) => a.id));
    assert.deepEqual(open, ['symlinks-removed', 'symlink-targets', 'pending-at-removal', 'pending-at-inventory']);
  } finally {
    m.mock.restore();
  }
});

test('AT-46: independent failures are all collected in one session, each with its trace', { skip: SKIP }, async () => {
  const { report, r } = await session(
    {
      // Two unrelated defects outside the foundational claims: a removal that ignores a lock, and an inventory that overlooks the read-only attribute.
      tamper: (p) => ({
        ...p,
        lock: () => () => undefined,
        fs: {
          ...p.fs,
          lstat: (x) => {
            const st = p.fs.lstat(x);
            if (st.isFile()) st.mode |= 0o222n;
            return st;
          },
        },
      }),
    },
    ['NA-01', 'NA-04', 'NA-05', 'NA-06'],
  );
  assert.deepEqual(outcomes(report), ['NA-01 PASS', 'NA-04 FAIL', 'NA-05 FAIL', 'NA-06 PASS']);
  assert.deepEqual(failedClaims(report), ['locked', 'locked-restart', 'locked-later', 'read-only', 'read-only-untouched', 'read-only-restart']);
  assert.equal(report.exitCode, 1);
  assert.equal(report.stop, null);
  assert.match(report.cases[1]!.assertions[0]!.evidence, /last attempt: state closed.*calls: .*unlink note\.txt ok/);
  assert.deepEqual(left(r), [], 'the fixtures of failed cases are removed too');
});

const security = (bad: (file: boolean) => boolean, entry: { sddl: string; attributes: number } | null) => (p: Platform): Platform => ({
  ...p,
  security: async (items) => {
    const v = await p.security(items);
    return { ...v, entries: v.entries.map((e, i) => (bad(items[i]!.file) ? entry : e)) };
  },
});
const OPEN_TO_ALL = { sddl: 'O:SYG:SYD:(A;;FA;;;WD)', attributes: 0x10 };

test('AT-47: a failed foundational claim stops the session at once (A-049-01)', { skip: SKIP }, async (t) => {
  const defects: { claim: string; only: string; tamper?: RehearsalOptions['tamper']; also?: () => { mock: { restore(): void } } }[] = [
    { claim: 'folder-contract-c', only: 'NA-01', tamper: security((file) => !file, OPEN_TO_ALL) },
    { claim: 'folder-contract-c', only: 'NA-01', tamper: security((file) => !file, null) },
    { claim: 'content-inherits', only: 'NA-01', tamper: security((file) => file, OPEN_TO_ALL) },
    { claim: 'real-containment', only: 'NA-01', tamper: (p) => ({ ...p, launcherVariant: 'another' }) },
    {
      claim: 'private-temp',
      only: 'NA-01',
      also: () => {
        const real = Bench.prototype.lines;
        return mock.method(Bench.prototype, 'lines', function (this: Bench, e: string) {
          return real.call(this, e).map((l) => (l.t === 'facts' ? { ...l, tmp: false } : l));
        });
      },
    },
    // A second process that never ends, as far as anyone can see.
    { claim: 'cancelled-processes', only: 'NA-02', tamper: (p) => ({ ...p, look: async () => ({ state: 'unknown', created: null, createdMs: null }) }) },
    {
      claim: 'hard-link-outside',
      only: 'NA-06',
      tamper: (p) => ({
        ...p,
        fs: {
          ...p.fs,
          lstat: (x) => {
            const st = p.fs.lstat(x);
            if (st.isFile()) st.nlink = 1n;
            return st;
          },
        },
      }),
    },
    { claim: 'hard-link-blocks', only: 'NA-06', also: () => mock.method(AttemptFolders.prototype, 'admit', async () => null) },
    {
      // The launch is not refused for the unresolved attempt, but for an unrelated reason.
      claim: 'crash-running',
      only: 'NA-09',
      also: () => {
        const real = AttemptRegistry.prototype.reserve;
        return mock.method(AttemptRegistry.prototype, 'reserve', function (this: AttemptRegistry, ...x: Parameters<typeof real>) {
          const v = real.apply(this, x);
          return !v.ok && v.outcome === 'blocked_unresolved_work' ? { ...v, outcome: 'run_paused' as const } : v;
        });
      },
    },
    { claim: 'crash-acknowledge-early', only: 'NA-09', also: () => mock.method(AttemptRegistry.prototype, 'unresolved', () => []) },
  ];
  for (const d of defects) {
    await t.test(`${d.claim}${d.tamper === undefined ? '' : ' (platform)'}`, async () => {
      const m = d.also?.();
      try {
        const r = rehearsal(d.tamper !== undefined ? { tamper: d.tamper } : {});
        // One session per defect; the next case must not start.
        const after = CASES[CASES.findIndex((c) => c.id === d.only) + 1]?.id;
        const { report } = await session({}, after === undefined ? [d.only] : [d.only, after], r);
        assert.deepEqual(failedClaims(report), [d.claim], JSON.stringify(report.cases[0]));
        assert.match(report.cases[0]!.bodyError!, new RegExp(`^${d.claim}: `));
        assert.match(report.stop!, /safety-critical/);
        assert.equal(report.exitCode, 1);
        if (after !== undefined) assert.equal(report.cases[1]!.evidence, 'not-run');
        assert.deepEqual(left(r), []);
      } finally {
        m?.mock.restore();
      }
    });
  }
});

test('AT-56: a preparation-stage safety failure prevents the start of the provider (A-049-01)', { skip: SKIP }, async () => {
  const { report, r } = await session({ tamper: security((file) => !file, OPEN_TO_ALL) }, ['NA-01', 'NA-02']);
  assert.deepEqual(outcomes(report), ['NA-01 FAIL', 'NA-02 not-run']);
  const dir = path.join(r.parts.outputRoot, fs.readdirSync(r.parts.outputRoot)[0]!);
  const events = fs.readFileSync(path.join(dir, 'attempts-NA-01.jsonl'), 'utf8').split('\n').filter((l) => l !== '').map((l) => (JSON.parse(l) as { e: string }).e);
  assert.ok(events.includes('workdir') && !events.includes('dispatch'), events.join(' '));
  for (const f of fs.readdirSync(dir).filter((n) => n.startsWith('provider-'))) assert.equal(fs.readFileSync(path.join(dir, f), 'utf8'), '', 'no provider ever wrote a line');
});

// ---------------------------------------------------------------- A-049-02

/** The one host path below the simulated Local folder that ends in `name`. */
function find(r: Rehearsal, name: string): string {
  const hits = (fs.readdirSync(r.local, { recursive: true }) as string[]).filter((p) => path.basename(p) === name);
  assert.equal(hits.length, 1, `${name}: ${hits.join(', ')}`);
  return path.join(r.local, hits[0]!);
}
/** Puts a foreign read-only file at p; the registered one stays beside it. */
function swapFile(p: string): void {
  fs.renameSync(p, `${p}.moved`);
  fs.writeFileSync(p, 'foreign', { flag: 'wx' });
  fs.chmodSync(p, 0o444);
}
const modeOf = (p: string): number => fs.lstatSync(p).mode & 0o777;
const busy = (): never => assert.fail(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }));

test('AT-57: the read-only attribute is changed only on the registered file itself (A-049-02)', { skip: SKIP }, async (t) => {
  const swaps: { what: string; swap: (note: string, victim: string) => void; untouched: (note: string, victim: string) => string }[] = [
    { what: 'another file', swap: (n) => swapFile(n), untouched: (n) => n },
    { what: 'a symbolic link', swap: (n, v) => (fs.renameSync(n, `${n}.moved`), fs.symlinkSync(v, n)), untouched: (_n, v) => v },
    { what: 'a second name of the file', swap: (n) => fs.linkSync(n, `${n}.second`), untouched: (n) => n },
    {
      what: 'another folder around it',
      swap: (n) => {
        const d = path.dirname(n);
        fs.renameSync(d, `${d}.moved`);
        fs.mkdirSync(d);
        fs.writeFileSync(n, 'foreign', { mode: 0o444 });
      },
      untouched: (n) => n,
    },
  ];
  for (const at of ['before the check', 'between the check and the open'] as const) {
    for (const s of swaps) {
      await t.test(`${s.what}, ${at}`, async () => {
        const r = rehearsal();
        const victim = path.join(path.dirname(r.local), `victim-${Math.random()}`);
        fs.writeFileSync(victim, 'victim', { mode: 0o444 });
        let note = '';
        const swap = (): void => {
          if (note !== '') return;
          note = find(r, 'note.txt');
          s.swap(note, victim);
        };
        const set = Bench.prototype.setReadOnly;
        const open = fs.openSync;
        const m = mock.method(Bench.prototype, 'setReadOnly', function (this: Bench, rel: string, on: boolean) {
          if (on) return set.call(this, rel, on);
          if (at === 'before the check') {
            swap();
            return set.call(this, rel, on);
          }
          const o = mock.method(fs, 'openSync', (...a: Parameters<typeof fs.openSync>) => {
            if (path.basename(String(a[0])) === 'note.txt') swap();
            return open(...a);
          });
          try {
            return set.call(this, rel, on);
          } finally {
            o.mock.restore();
          }
        });
        try {
          const { report } = await session({}, ['NA-05', 'NA-06'], r);
          assert.notEqual(note, '');
          assert.equal(modeOf(s.untouched(note, victim)), 0o444, 'the attribute of what is there now was not changed');
          assert.equal(modeOf(victim), 0o444);
          assert.equal(fs.readFileSync(victim, 'utf8'), 'victim');
          assert.equal(report.cases[1]!.evidence, 'not-run');
          assert.notEqual(report.exitCode, 0);
          assert.match(report.cases[0]!.bodyError!, /left as it is|ELOOP/);
          // What cannot be told apart from the registered object is preserved and reported.
          assert.ok(report.fixtures.left.length > 0);
        } finally {
          m.mock.restore();
        }
      });
    }
  }
});

test('AT-58: every retry of a removal checks the object again (A-049-02)', { skip: SKIP }, async (t) => {
  const run = async (first: (note: string) => void): Promise<{ report: SuiteReport; note: string; tries: number }> => {
    let note = '';
    let tries = 0;
    const { report } = await session(
      {
        tamper: (p) => ({
          ...p,
          removePorts: {
            ...p.removePorts,
            unlink: (x) => {
              if (path.win32.basename(x) === 'note.txt' && ++tries === 1) {
                note = p.host(x);
                first(note);
                busy();
              }
              p.removePorts.unlink(x);
            },
          },
        }),
      },
      ['NA-05', 'NA-06'],
    );
    return { report, note, tries };
  };
  await t.test('nothing changed: the second try removes it', async () => {
    const { report, tries } = await run(() => undefined);
    assert.equal(report.exitCode, 0, JSON.stringify(report.completionReasons));
    assert.ok(tries >= 2);
  });
  await t.test('the file was replaced between two tries', async () => {
    const { report, note, tries } = await run(swapFile);
    assert.equal(tries, 1, 'no second removal call');
    assert.equal(fs.readFileSync(note, 'utf8'), 'foreign');
    assert.match(report.stop!, /exception|left/);
    assert.ok(report.fixtures.left.some((l) => /note\.txt/.test(l.where)));
    assert.equal(report.cases[1]!.evidence, 'not-run');
  });
  await t.test('its folder was replaced between two tries', async () => {
    const { report, note, tries } = await run((n) => {
      const d = path.dirname(n);
      fs.renameSync(d, `${d}.moved`);
      fs.mkdirSync(d);
      fs.writeFileSync(n, 'foreign');
    });
    assert.equal(tries, 1);
    assert.equal(fs.readFileSync(note, 'utf8'), 'foreign');
    assert.equal(report.cases[1]!.evidence, 'not-run');
    assert.ok(report.fixtures.left.length > 0);
  });
});

test('AT-59: every retry of a move checks both names again (A-049-02)', { skip: SKIP }, async (t) => {
  for (const what of ['source replaced', 'new name taken'] as const) {
    await t.test(what, async () => {
      const real = fs.renameSync;
      let tries = 0;
      let foreign = '';
      const m = mock.method(fs, 'renameSync', (from: string, to: string) => {
        if (path.basename(to) !== 'm2.txt') return real(from, to);
        if (++tries > 1) return real(from, to);
        if (what === 'source replaced') real(from, `${from}.moved`);
        foreign = what === 'source replaced' ? from : to;
        fs.writeFileSync(foreign, 'foreign', { flag: 'wx' });
        return busy();
      });
      try {
        const { report } = await session({}, ['NA-07', 'NA-08']);
        assert.equal(tries, 1, 'no second move');
        assert.equal(fs.readFileSync(foreign, 'utf8'), 'foreign');
        assert.match(report.cases[0]!.bodyError!, /fixture move: .*(not the registered object|new name is taken)/);
        assert.equal(report.cases[1]!.evidence, 'not-run');
        assert.notEqual(report.exitCode, 0);
      } finally {
        m.mock.restore();
      }
    });
  }
});

test('AT-48: an exception stops the session, and while a process is not proven ended every fixture stays', { skip: SKIP }, async () => {
  const thrown = await session({ tamper: () => assert.fail('no platform') as never }, ['NA-01', 'NA-05']);
  assert.deepEqual(outcomes(thrown.report), ['NA-01 FAIL', 'NA-05 not-run']);
  assert.match(thrown.report.stop!, /fixture was left|exception/);

  let looks = 0;
  const { report, r } = await session({ tamper: (p) => ({ ...p, look: async (pid) => (++looks <= 3 ? p.look(pid) : { state: 'unknown', created: null, createdMs: null }) }) }, ['NA-09']);
  assert.equal(report.cases[0]!.outcome, 'FAIL');
  assert.match(report.stop!, /not observed to end/);
  assert.match(report.cases[0]!.cleanupSkipped!, /unresolved process/);
  assert.ok(report.fixtures.left.length > 1 && left(r).length === 1, 'nothing was removed');
});

test('AT-49: a fixture of an earlier run means nothing is run', { skip: SKIP }, async () => {
  const r = rehearsal();
  fs.mkdirSync(path.join(r.local, 'br-s3-ABCDEFGHJKLMNPQRSTUVWXYZ'));
  const { report } = await session({}, undefined, r);
  assert.equal(report.exitCode, 5);
  assert.ok(report.cases.every((c) => c.evidence === 'not-run'));
  assert.deepEqual(left(r), ['br-s3-ABCDEFGHJKLMNPQRSTUVWXYZ']);
});

test('AT-50: a step a case cannot carry out is a harness error, not a result about the product', { skip: SKIP }, async () => {
  const m = mock.method(fs, 'linkSync', () => assert.fail(Object.assign(new Error('EIO'), { code: 'EIO' })));
  try {
    const { report, r } = await session({}, ['NA-06', 'NA-05']);
    assert.deepEqual(outcomes(report), ['NA-05 PASS', 'NA-06 FAIL']);
    assert.match(report.stop!, /exception failure/);
    assert.deepEqual(left(r), []);
  } finally {
    m.mock.restore();
  }
});
