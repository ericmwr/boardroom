/** Assignment 010B: inventory, links, removal failures, quarantine and eligibility. Cloud evidence only. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isPlainName, MAX_DEPTH, MAX_ENTRIES } from '../../src/attempts/inventory.ts';
import type { AttemptResult } from '../../src/m0/types.ts';
import { tempDir } from '../m0a/helpers.ts';
import { SDDL_A } from '../readiness/helpers.ts';
import { assertWithheld, attemptNames, attemptsUsed, type Bench, bench, folderOf, run, SKIP } from './support.ts';

/** Runs one attempt in which `fill` acts on the attempt folder (host path) once the launch is journaled. */
async function runWith(b: Bench, fill: (dir: string) => void): Promise<AttemptResult> {
  b.ctx.faultHooks = { afterDispatch: () => fill(b.host(folderOf(b.registry.attempts().at(-1)!.attemptId))) };
  try {
    return await run(b, { scenario: 'echo' });
  } finally {
    delete b.ctx.faultHooks;
  }
}
const errno = (code: string): never => {
  throw Object.assign(new Error(code), { code });
};
/** Content, mode, link count and times of an object outside the attempt folder. */
const sentinel = (p: string): unknown => {
  const s = fs.lstatSync(p);
  return [s.isDirectory() ? fs.readdirSync(p) : fs.readFileSync(p, 'utf8'), s.mode, s.nlink, s.mtimeMs, s.ctimeMs, s.ino];
};
const removals = (b: Bench): string[] => b.calls.filter((c) => !c.startsWith('mkdir'));

/** The folder is kept exactly, the reply is withheld, the attempt is counted once; then what the class says about launches. */
async function kept(b: Bench, r: AttemptResult, cls: string, reason: string, blocks: boolean): Promise<void> {
  assert.deepEqual([r.outcome, r.dispatched], ['success', true]);
  assert.deepEqual([r.workdir!.class, r.workdir!.reason, r.workdir!.removed], [cls, reason, false]);
  assert.equal(r.workdir!.verdict, cls[0] === 'B' ? 'failed' : 'unknown');
  assertWithheld(b, r);
  assert.deepEqual(removals(b), [], 'nothing is removed');
  assert.equal(attemptsUsed(b), 1);
  const s = await b.folders.status();
  assert.deepEqual(s.kept, [{ attemptId: r.attemptId, class: cls, reason, blocks }]);
  assert.equal(s.blocker, blocks ? `kept-folder-${cls.toLowerCase()}` : null);
  const next = await run(b, { scenario: 'echo' });
  assert.equal(next.outcome, blocks ? 'blocked_isolation' : 'success');
}

test('AT-10 a link is removed as a name; its target is not touched (RW-L21)', { skip: SKIP }, async () => {
  const b = await bench('link');
  const out = tempDir('sentinel');
  fs.writeFileSync(path.join(out, 'keep'), 'outside');
  const before = [sentinel(out), sentinel(path.join(out, 'keep'))];
  const r = await runWith(b, (d) => {
    fs.symlinkSync(out, path.join(d, 'to-folder'));
    fs.symlinkSync(path.join(out, 'keep'), path.join(d, 'tmp', 'to-file'));
    fs.symlinkSync('/nowhere', path.join(d, 'dangling'));
  });
  assert.deepEqual([r.accepted, r.workdir!.class, r.workdir!.removed], [true, 'none', true]);
  assert.deepEqual([sentinel(out), sentinel(path.join(out, 'keep'))], before);
  assert.deepEqual(attemptNames(b), []);
});

test('AT-11 a hard-linked file: nothing is removed, the other name is untouched, launches stop (RW-L35)', { skip: SKIP }, async () => {
  const b = await bench('hard');
  const f = path.join(b.x.w.root, 'outside.txt');
  fs.writeFileSync(f, 'outside');
  let before: unknown;
  const r = await runWith(b, (d) => {
    fs.linkSync(f, path.join(d, 'linked'));
    before = sentinel(f);
  });
  await kept(b, r, 'B4', 'hard-linked-file', true);
  assert.deepEqual(sentinel(f), before);
});

test('AT-12 unknown reparse points and disagreeing detections stop launches; unclassifiable entries do not (RW-L44)', { skip: SKIP }, async (t) => {
  const cases = [
    ['reparse', { attributes: 0x420, error: 'reparse-point', sddl: null }, 'B3', 'unknown-reparse-point', true],
    ['placeholder', { attributes: 0x400020 }, 'B3', 'placeholder-entry', true],
    ['attributes', { attributes: null, error: 'attributes-unavailable' }, 'U2', 'entry-not-classified', false],
  ] as const;
  for (const [name, answer, cls, reason, blocks] of cases) {
    await t.test(name, async () => {
      const b = await bench('entry');
      b.answers.set('odd', answer);
      await kept(b, await runWith(b, (d) => fs.writeFileSync(path.join(d, 'odd'), 'x')), cls, reason, blocks);
    });
  }
  await t.test('a link only Node reports', async () => {
    const b = await bench('entry');
    b.answers.set('odd', { attributes: 0x20, error: null });
    await kept(b, await runWith(b, (d) => fs.symlinkSync('/nowhere', path.join(d, 'odd'))), 'B3', 'link-detections-disagree', true);
  });
  await t.test('a socket or pipe', async () => {
    const b = await bench('entry');
    await kept(b, await runWith(b, (d) => execFileSync('mkfifo', [path.join(d, 'pipe')])), 'U2', 'entry-not-classified', false);
  });
  await t.test('a folder that cannot be listed', async () => {
    const b = await bench('entry');
    const readdir = b.io.readdir;
    b.io.readdir = (p) => (p.endsWith('\\closed') ? errno('EACCES') : readdir(p));
    await kept(b, await runWith(b, (d) => fs.mkdirSync(path.join(d, 'closed'))), 'U2', 'folder-not-listed', false);
  });
  await t.test('a name ordinary Windows calls would change, and two names that differ only in case', async () => {
    for (const names of [['ends-with-dot.'], ['CON.txt'], ['a:b'], ['Same', 'same']]) {
      const b = await bench('entry');
      await kept(b, await runWith(b, (d) => names.forEach((n) => fs.writeFileSync(path.join(d, n), 'x'))), 'U2', 'entry-name', false);
    }
  });
  await t.test('the worst finding wins', async () => {
    const b = await bench('entry');
    b.answers.set('ro', { attributes: 0x21 });
    b.answers.set('odd', { attributes: null, error: 'attributes-unavailable' });
    const r = await runWith(b, (d) => {
      fs.writeFileSync(path.join(d, 'ro'), 'x');
      fs.writeFileSync(path.join(d, 'odd'), 'x');
      fs.mkdirSync(path.join(d, 'sub'));
      fs.writeFileSync(path.join(d, 'sub', 'one'), 'x');
      fs.linkSync(path.join(d, 'sub', 'one'), path.join(d, 'sub', 'two'));
    });
    await kept(b, r, 'B4', 'hard-linked-file', true);
  });
});

test('AT-13 plain names', () => {
  for (const n of ['a', '.hidden', 'a b', 'console', 'COM10', 'x.con']) assert.equal(isPlainName(n), true, n);
  for (const n of ['', 'a ', 'a.', 'nul', 'NUL.txt', 'com1', 'LPT\u00b2.log', 'a\\b', 'a/b', 'a*', 'a\u0001', 'bad\ufffd']) assert.equal(isPlainName(n), false, JSON.stringify(n));
});

test('AT-14 inventory bounds: more entries or more depth than allowed (RW-L23, RW-L43)', { skip: SKIP }, async (t) => {
  await t.test('entries', async () => {
    const b = await bench('many');
    const r = await runWith(b, (d) => {
      for (let i = 0; i < MAX_ENTRIES; i++) fs.writeFileSync(path.join(d, `f${i}`), '');
    });
    await kept(b, r, 'U1', 'bounded-entries', false);
  });
  await t.test('depth', async () => {
    const b = await bench('deep');
    const r = await runWith(b, (d) => fs.mkdirSync(path.join(d, ...Array<string>(MAX_DEPTH).fill('d')), { recursive: true }));
    assert.equal(r.workdir!.class, 'none', 'exactly the allowed depth is removed');
    const s = await bench('deep');
    await kept(s, await runWith(s, (d) => fs.mkdirSync(path.join(d, ...Array<string>(MAX_DEPTH + 1).fill('d')), { recursive: true })), 'U1', 'bounded-depth', false);
  });
  await t.test('several hundred files need several probe runs and are all removed', async () => {
    const b = await bench('batches');
    const r = await runWith(b, (d) => {
      for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(d, 'tmp', `f${i}`), '');
    });
    assert.deepEqual([r.workdir!.removed, r.accepted], [true, true]);
    assert.ok(b.probes.count > 5);
  });
});

test('AT-15 a changed folder, changed permissions or a changed work root after the attempt (RW-L16, RW-L24)', { skip: SKIP }, async (t) => {
  await t.test('the folder was replaced', async () => {
    const b = await bench('after-swap');
    const r = await runWith(b, (d) => {
      // The process keeps its open folder; only the name now leads elsewhere.
      fs.renameSync(d, path.join(b.x.w.root, 'moved'));
      fs.cpSync(path.join(b.x.w.root, 'moved'), d, { recursive: true });
    });
    await kept(b, r, 'B1', 'folder-replaced', true);
  });
  await t.test('the folder became a link', async () => {
    const b = await bench('after-link');
    const r = await runWith(b, (d) => {
      fs.renameSync(d, path.join(b.x.w.root, 'moved'));
      fs.symlinkSync(path.join(b.x.w.root, 'moved'), d);
    });
    await kept(b, r, 'B1', 'folder-replaced', true);
  });
  await t.test('its permissions changed', async () => {
    const b = await bench('after-acl');
    const r = await runWith(b, (d) => b.answers.set(path.basename(d), { sddl: SDDL_A }));
    await kept(b, r, 'B2', 'folder-permissions', true);
  });
  await t.test('the work root can no longer be verified', async () => {
    const b = await bench('after-root');
    const r = await runWith(b, () => {
      b.presence.value = { kind: 'error', code: 'x' } as typeof b.presence.value;
    });
    b.presence.value = { kind: 'none' };
    await kept(b, r, 'B5', 'work-root-unverified', true);
  });
});

test('AT-16 ordinary removal failures keep the reply and launches, and nothing is changed to force them (RW-L36, RW-L45)', { skip: SKIP }, async (t) => {
  const ordinary = async (b: Bench, r: AttemptResult, cls: string, reason: string): Promise<void> => {
    assert.deepEqual([r.outcome, r.accepted, r.workdir!.verdict, r.workdir!.class, r.workdir!.reason, r.workdir!.removed], ['success', true, 'verified', cls, reason, false]);
    assert.equal(r.replyText, 'question');
    assert.deepEqual((await b.folders.status()).kept, [{ attemptId: r.attemptId, class: cls, reason, blocks: false }]);
    assert.equal((await run(b, { scenario: 'echo' })).outcome, 'success');
  };
  await t.test('read-only file', async () => {
    const b = await bench('ro');
    b.answers.set('ro', { attributes: 0x21 });
    const r = await runWith(b, (d) => fs.writeFileSync(path.join(d, 'ro'), 'x'));
    assert.deepEqual(removals(b), []);
    await ordinary(b, r, 'A2', 'read-only-entry');
  });
  for (const [code, cls, reason] of [['EBUSY', 'A1', 'locked-entry'], ['EPERM', 'A3', 'removal-refused']] as const) {
    await t.test(code, async () => {
      const b = await bench('locked');
      const unlink = b.io.unlink;
      b.io.unlink = (p) => (p.endsWith('\\held') ? errno(code) : unlink(p));
      const r = await runWith(b, (d) => fs.writeFileSync(path.join(d, 'held'), 'x'));
      await ordinary(b, r, cls, reason);
    });
  }
  await t.test('the name stays after the call (delete pending)', async () => {
    const b = await bench('pending');
    b.io.unlink = () => undefined;
    await ordinary(b, await runWith(b, (d) => fs.writeFileSync(path.join(d, 'held'), 'x')), 'A1', 'removal-pending');
  });
});

test('AT-17 a change during removal stops it at once and withholds the reply (RW-L40)', { skip: SKIP }, async (t) => {
  const fill = (d: string): void => {
    fs.mkdirSync(path.join(d, 'sub'));
    for (const n of ['one', 'two']) fs.writeFileSync(path.join(d, 'sub', n), n);
  };
  /** Runs `change` right after the first removed file; nothing may be removed after it. */
  const during = async (change: (dir: string) => void, reason: string): Promise<void> => {
    const b = await bench('phase2');
    const unlink = b.io.unlink;
    let after = -1;
    b.io.unlink = (p) => {
      unlink(p);
      if (after !== -1) return;
      change(b.host(path.win32.dirname(path.win32.dirname(p))));
      after = removals(b).length;
    };
    const r = await runWith(b, fill);
    assert.deepEqual([r.workdir!.class, r.workdir!.reason, r.workdir!.verdict, r.accepted], ['B1', reason, 'failed', false]);
    assertWithheld(b, r);
    assert.ok(after > 0);
    assert.equal(removals(b).length, after, 'no removal is tried after the change');
    const integrity = b.registry.getAttempt(r.attemptId!)!.workdir!.integrity!;
    assert.equal(integrity.verdict, 'verified', 'the provisional verdict stays as it was journaled');
    assert.equal((await b.folders.status()).blocker, 'kept-folder-b1');
  };
  await t.test('the subfolder is replaced', () => during((d) => {
    fs.renameSync(path.join(d, 'sub'), path.join(d, '..', '..', '..', 'gone'));
    fs.mkdirSync(path.join(d, 'sub'));
    fs.writeFileSync(path.join(d, 'sub', 'one'), 'theirs');
  }, 'changed-before-removal'));
  await t.test('the attempt folder is replaced', () => during((d) => {
    fs.renameSync(d, path.join(d, '..', '..', '..', 'gone'));
    fs.mkdirSync(path.join(d, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(d, 'sub', 'one'), 'theirs');
  }, 'changed-before-removal'));
  await t.test('a file is rewritten', () => during((d) => fs.writeFileSync(path.join(d, 'sub', 'one'), 'other content'), 'changed-before-removal'));
  await t.test('a file is replaced by a link', () => during((d) => {
    fs.unlinkSync(path.join(d, 'sub', 'one'));
    fs.symlinkSync('/nowhere', path.join(d, 'sub', 'one'));
  }, 'changed-before-removal'));
  await t.test('a new entry appears in a folder', async () => {
    const b = await bench('phase2');
    const unlink = b.io.unlink;
    b.io.unlink = (p) => {
      unlink(p);
      if (p.endsWith('\\one')) fs.writeFileSync(b.host(path.win32.join(path.win32.dirname(p), 'new')), 'x');
    };
    const r = await runWith(b, fill);
    assert.deepEqual([r.workdir!.class, r.workdir!.reason, r.accepted], ['B1', 'new-entry', false]);
    assert.deepEqual(fs.readdirSync(b.host(`${folderOf(r.attemptId!)}\\sub`)), ['new']);
  });
});

test('AT-18 processes that are not accounted for: no inventory, no removal, no reply', { skip: SKIP }, async (t) => {
  for (const mode of ['ignore-terminate', 'skip-terminate', 'extra-field', 'crash-after-ready', 'no-ready', 'setup-failed:assign-job', 'setup-failed:create-process']) {
    await t.test(mode, async () => {
      const b = await bench('proc', { mode });
      const r = await run(b, { scenario: 'slow', deadlineMs: 1_500 });
      assertWithheld(b, r);
      assert.equal(attemptsUsed(b), 1);
      const unresolved = b.registry.unresolved().some((u) => u.attemptId === r.attemptId);
      if (mode === 'setup-failed:create-process') {
        assert.deepEqual([r.workdir!.class, r.workdir!.removed, unresolved], ['none', true, false], 'the launcher itself says no provider was created');
        return;
      }
      assert.deepEqual([r.workdir!.class, r.workdir!.removed], unresolved ? ['C4', false] : ['B5', false]);
      assert.deepEqual(removals(b), []);
      assert.equal(attemptNames(b).length, 1);
      assert.equal((await run(b)).outcome, unresolved ? 'blocked_unresolved_work' : 'blocked_isolation');
    });
  }
});

test('AT-19 a kept folder is released only by its removal by hand and an acknowledgement; foreign entries block unnamed', { skip: SKIP }, async () => {
  const b = await bench('ack');
  const r = await runWith(b, (d) => {
    fs.writeFileSync(path.join(d, 'a'), 'x');
    fs.linkSync(path.join(d, 'a'), path.join(d, 'b'));
  });
  const id = r.attemptId!;
  assert.deepEqual(await b.folders.acknowledge(id, 'removed by hand'), { ok: false, reason: 'folder-still-present' });
  const dir = b.host(folderOf(id));
  fs.renameSync(dir, path.join(b.x.w.root, 'by-hand'));
  assert.equal((await run(b)).outcome, 'blocked_isolation', 'absence alone releases nothing');
  assert.deepEqual(await b.folders.acknowledge(id, ' '), { ok: false, reason: 'note-missing' });
  assert.deepEqual(await b.folders.acknowledge(id, 'removed by hand'), { ok: true });
  assert.deepEqual(await b.folders.acknowledge(id, 'again'), { ok: false, reason: 'nothing-to-acknowledge' });
  assert.equal((await run(b)).outcome, 'success');
  assert.equal(b.registry.getAttempt(id)!.workdir!.eligibility!.eligible, false, 'the decision about the reply stays');
  // The same name coming back is foreign now.
  fs.mkdirSync(dir);
  const s = await b.folders.status();
  assert.deepEqual([s.blocker, s.foreignEntries, s.kept], ['foreign-entry', 1, []]);
  const blocked = await run(b);
  assert.deepEqual([blocked.outcome, blocked.diagnostics.reasons], ['blocked_isolation', ['foreign-entry']]);
  assert.ok(fs.existsSync(dir));
});

test('AT-20 more than 20 kept folders stop launches', { skip: SKIP }, async () => {
  const b = await bench('twenty', { budget: 30 });
  b.io.unlink = () => errno('EBUSY');
  for (let i = 0; i < 21; i++) assert.equal((await runWith(b, (d) => fs.writeFileSync(path.join(d, 'held'), 'x'))).accepted, true);
  assert.deepEqual((await run(b)).diagnostics.reasons, ['too-many-kept-folders']);
});
