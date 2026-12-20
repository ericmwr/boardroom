/**
 * S22: S3-L39, the S3 native fixture boundary (Assignment 005B.3E, S3.4).
 * EC-2 only: real POSIX folders stand in for %TEMP%; the probe's
 * attributes and the owner/access facts are simulated per path. These
 * tests prove the boundary logic of test/native-s3/support/boundary.ts,
 * never Windows behaviour (the native rows run only from
 * `npm run native:s3` after their authorization).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { BASE_PREFIX, createFixtureBase, folderPrivacy, helperTargetInsideBase, type LedgerEvent, restoreFixtureBase, verifyTemp, type VerifiedTemp } from '../native-s3/support/boundary.ts';
import { cleanupBase } from '../native-s3/support/cleanup.ts';
import { type Call, fakeTemp, faults, FOREIGN_SDDL, posixPorts, removeTemp, SHARED_SDDL, TOKEN } from './support/native-fixture-ports.ts';
import { exclusiveWrite } from '../native-s3/support/exclusive-file.ts';

async function setup(mod: (f: ReturnType<typeof faults>, temp: string) => void = () => undefined) {
  const temp = fakeTemp();
  const f = faults();
  mod(f, temp);
  const calls: Call[] = [];
  const ports = posixPorts(temp, f, calls);
  return { temp, f, ports, calls, done: () => removeTemp(temp) };
}

async function verified(ports: ReturnType<typeof posixPorts>): Promise<VerifiedTemp> {
  const v = await verifyTemp(ports);
  assert.equal(v.ok, true, v.ok ? '' : v.reason);
  return (v as { ok: true; temp: VerifiedTemp }).temp;
}

test('S3-L39 temporary folder: verified by facts, private, with the identity chain recorded', async () => {
  const s = await setup();
  try {
    const t = await verified(s.ports);
    assert.equal(t.path, s.temp);
    assert.equal(t.privacy, 'private');
    assert.equal(t.chain.length, s.temp.split('/').length - 1, 'every component above the folder is recorded, root first');
    assert.equal(t.chain[0]!.path, '/');
    assert.ok(!s.calls.some((c) => c.op === 'mkdir'), 'verification never creates anything');
  } finally {
    s.done();
  }
});

test('S3-L39 temporary folder refusals: resolution, links, either detection, owner, token, lexical form', async (t) => {
  const cases: [string, (f: ReturnType<typeof faults>, temp: string) => void, RegExp][] = [
    ['real path differs (link, subst, short name)', (f, temp) => f.realpathOverride.set(temp, `${temp}-elsewhere`), /reached through a link/],
    ['a component cannot be inspected', (f, temp) => f.lstatError.set(path.dirname(temp), 'EACCES'), /cannot be inspected \(EACCES\)/],
    ['the probe reports a reparse point on a component', (f, temp) => f.reparse.add(path.dirname(temp)), /probe did not confirm/],
    ['the probe cannot read a component', (f, temp) => f.noAttributes.add(temp), /probe did not confirm/],
    ['owned by another account', (f, temp) => f.sddl.set(temp, FOREIGN_SDDL), /not owned by the current user/],
    ['the token cannot be read', (f) => (f.token = null), /owner of the temporary folder could not be read/],
  ];
  for (const [name, mod, re] of cases) {
    await t.test(name, async () => {
      const s = await setup(mod);
      try {
        const v = await verifyTemp(s.ports);
        assert.equal(v.ok, false);
        assert.match((v as { reason: string }).reason, re);
        assert.ok(!s.calls.some((c) => c.op === 'mkdir'));
      } finally {
        s.done();
      }
    });
  }
  await t.test('a component that is a link (lstat)', async () => {
    const s = await setup();
    try {
      const link = path.join(s.temp, 'lnk');
      fs.mkdirSync(path.join(s.temp, 'real'));
      fs.symlinkSync(path.join(s.temp, 'real'), link);
      const p = posixPorts(link, s.f);
      p.realpath = (x) => x; // even if resolution were fooled, lstat of the component itself refuses
      const v = await verifyTemp(p);
      assert.equal(v.ok, false);
      assert.match((v as { reason: string }).reason, /not a plain directory \(link\)/);
      fs.unlinkSync(link);
    } finally {
      s.done();
    }
  });
  await t.test('relative or root path', async () => {
    const s = await setup();
    try {
      for (const bad of ['tmp/x', '/', '/tmp/../tmp']) {
        const p = posixPorts(bad, s.f);
        const v = await verifyTemp(p);
        assert.equal(v.ok, false, bad);
        assert.match((v as { reason: string }).reason, /plain absolute path/);
      }
    } finally {
      s.done();
    }
  });
  await t.test('Windows: TEMP, TMP and os.tmpdir() must agree and lie inside the profile (checked before any file-system call)', async () => {
    const s = await setup();
    try {
      const win = { ...posixPorts('C:\\Users\\tester\\AppData\\Local\\Temp', s.f), platform: 'win32' as const };
      const env = (e: Record<string, string | undefined>) => ({ ...win, env: (n: string) => e[n] });
      const T = 'C:\\Users\\tester\\AppData\\Local\\Temp';
      const P = 'C:\\Users\\tester';
      const r1 = await verifyTemp(env({ TEMP: T, USERPROFILE: P }));
      assert.match((r1 as { reason: string }).reason, /TEMP and TMP must both be set/);
      const r2 = await verifyTemp(env({ TEMP: T, TMP: 'D:\\Temp', USERPROFILE: P }));
      assert.match((r2 as { reason: string }).reason, /differ/);
      const r3 = await verifyTemp(env({ TEMP: T, TMP: T, USERPROFILE: 'C:\\Users\\other' }));
      assert.match((r3 as { reason: string }).reason, /not inside the user profile/);
      const r4 = await verifyTemp({ ...env({ TEMP: 'C:\\Users\\tester\\TEMP~1', TMP: 'C:\\Users\\tester\\TEMP~1', USERPROFILE: P }), tmpdir: () => 'C:\\Users\\tester\\TEMP~1', realpath: () => 'C:\\Users\\tester\\Temporary Files' });
      assert.match((r4 as { reason: string }).reason, /reached through a link, junction, subst drive or short name/);
      assert.ok(!s.calls.some((c) => c.op === 'lstat' && c.path.startsWith('C:')), 'no file-system inspection of a refused Windows temporary folder');
    } finally {
      s.done();
    }
  });
});

test('S3-L39 base: fresh exclusive creation with 144 random bits, verified and registered before use', async () => {
  const s = await setup();
  const events: LedgerEvent[] = [];
  try {
    const t = await verified(s.ports);
    const r = await createFixtureBase(s.ports, t, { append: (e) => events.push(e) });
    assert.equal(r.ok, true);
    const b = (r as { ok: true; base: import('../native-s3/support/boundary.ts').FixtureBase }).base;
    assert.ok(b.name.startsWith(BASE_PREFIX) && b.name.length === BASE_PREFIX.length + 24);
    assert.equal(path.dirname(b.path), s.temp);
    assert.equal(b.privateForWeakFixtures(), true);
    assert.deepEqual(events.map((e) => e.event), ['base-intent', 'base-registered'], 'intent is recorded before the mkdir, registration right after it');
    assert.equal(s.calls.filter((c) => c.op === 'mkdir').length, 1, 'one non-recursive mkdir');
    const c = await cleanupBase(b, s.ports);
    assert.equal(c.complete, true);
  } finally {
    s.done();
  }
});

test('S3-L39 base: a pre-existing folder of the same name is never used, never entered, never changed', async () => {
  const s = await setup();
  try {
    const t = await verified(s.ports);
    const name = `${BASE_PREFIX}${'P'.repeat(24)}`;
    s.f.suffix = () => 'P'.repeat(24);
    fs.mkdirSync(path.join(s.temp, name));
    fs.writeFileSync(path.join(s.temp, name, 'someone-elses.txt'), 'keep');
    const r = await createFixtureBase(s.ports, t);
    assert.equal(r.ok, false);
    assert.match((r as { reason: string }).reason, /could not be created exclusively \(EEXIST\)/);
    assert.equal((r as { created: unknown }).created, null, 'nothing is registered for cleanup');
    assert.equal(fs.readFileSync(path.join(s.temp, name, 'someone-elses.txt'), 'utf8'), 'keep');
    assert.ok(!s.calls.some((c) => c.path.startsWith(path.join(s.temp, name)) && c.op !== 'mkdir'), 'the existing folder is not inspected or entered');
  } finally {
    s.done();
  }
});

test('S3-L39 base refusals after creation: the empty base is registered, refused and removed by the cleanup rules', async (t) => {
  const cases: [string, (f: ReturnType<typeof faults>, temp: string, name: string) => void, RegExp][] = [
    ['the probe reports a reparse point', (f, temp, name) => f.reparse.add(path.join(temp, name)), /probe did not confirm the base/],
    ['owned by another account', (f, temp, name) => f.sddl.set(path.join(temp, name), FOREIGN_SDDL), /not owned by the current user/],
    ['resolves elsewhere', (f, temp, name) => f.realpathOverride.set(path.join(temp, name), '/elsewhere'), /resolves elsewhere/],
  ];
  for (const [label, mod, re] of cases) {
    await t.test(label, async () => {
      const s = await setup();
      try {
        const tv = await verified(s.ports);
        const name = `${BASE_PREFIX}${'R'.repeat(24)}`;
        s.f.suffix = () => 'R'.repeat(24);
        mod(s.f, s.temp, name);
        const r = await createFixtureBase(s.ports, tv);
        assert.equal(r.ok, false);
        assert.match((r as { reason: string }).reason, re);
        const created = (r as { created: import('../native-s3/support/boundary.ts').FixtureBase | null }).created;
        assert.ok(created !== null);
        s.f.reparse.clear(); // the probe-only reparse fact was the refusal reason; a real POSIX folder underneath
        const c = await cleanupBase(created, s.ports);
        assert.equal(c.complete, true);
        assert.equal(fs.existsSync(path.join(s.temp, name)), false);
      } finally {
        s.done();
      }
    });
  }
  await t.test('a random name of the wrong shape is refused before any creation', async () => {
    const s = await setup();
    try {
      const tv = await verified(s.ports);
      s.f.suffix = () => '../escape';
      const r = await createFixtureBase(s.ports, tv);
      assert.equal(r.ok, false);
      assert.ok(!s.calls.some((c) => c.op === 'mkdir'));
    } finally {
      s.done();
    }
  });
});

test('S3-L39 privacy: weakened descriptors need a private base and a private temporary folder', async () => {
  assert.equal(folderPrivacy({ sddl: SHARED_SDDL, token: TOKEN }), 'not-private');
  assert.equal(folderPrivacy({ sddl: FOREIGN_SDDL, token: TOKEN }), 'not-private');
  assert.equal(folderPrivacy({ sddl: null, token: TOKEN }), 'uncertain');
  assert.equal(folderPrivacy({ sddl: SHARED_SDDL, token: null }), 'uncertain');
  assert.equal(folderPrivacy({ sddl: SHARED_SDDL.replace('(A;OICI;0x1200a9;;;BU)', ''), token: { ...TOKEN, elevated: true } }), 'uncertain', 'an elevated token never stands in for the user');
  for (const [where, expectTemp] of [['temp', 'not-private'], ['base', 'private']] as const) {
    const s = await setup();
    try {
      const name = `${BASE_PREFIX}${'V'.repeat(24)}`;
      s.f.suffix = () => 'V'.repeat(24);
      s.f.sddl.set(where === 'temp' ? s.temp : path.join(s.temp, name), SHARED_SDDL);
      const tv = await verified(s.ports);
      assert.equal(tv.privacy, expectTemp);
      const r = await createFixtureBase(s.ports, tv);
      assert.equal(r.ok, true);
      const b = (r as { ok: true; base: import('../native-s3/support/boundary.ts').FixtureBase }).base;
      assert.equal(b.privateForWeakFixtures(), false, `${where} shared: permission fixtures refused`);
      assert.equal((await cleanupBase(b, s.ports)).complete, true);
    } finally {
      s.done();
    }
  }
});

async function withBase(body: (b: import('../native-s3/support/boundary.ts').FixtureBase, s: Awaited<ReturnType<typeof setup>>) => Promise<void>): Promise<void> {
  const s = await setup();
  try {
    const tv = await verified(s.ports);
    const r = await createFixtureBase(s.ports, tv);
    assert.equal(r.ok, true);
    const b = (r as { ok: true; base: import('../native-s3/support/boundary.ts').FixtureBase }).base;
    try {
      await body(b, s);
    } finally {
      await cleanupBase(b, s.ports);
    }
  } finally {
    s.done();
  }
}

test('S3-L39 runtime check before every mutation: names, registered parents, identities', async (t) => {
  await t.test('fixed names only, bounded depth, never outside the base', () =>
    withBase(async (b) => {
      for (const bad of ['..', '.', '../x', 'a/../b', '.hidden', 'trailing.', 'a b', 'a/b/c/d/e/f/g', '', 'x'.repeat(65)]) assert.match(b.checkBeforeMutation(bad) ?? '', /naming rule/, bad);
      assert.equal(b.checkBeforeMutation('ok_name-1'), null);
    }));
  await t.test('the parent must be a registered directory with its registered identity', () =>
    withBase(async (b, s) => {
      assert.match(b.checkBeforeMutation('x/y') ?? '', /not a registered directory/);
      fs.mkdirSync(path.join(b.path, 'stranger')); // made by someone else: never a parent
      assert.match(b.checkBeforeMutation('stranger/y') ?? '', /not a registered directory/);
      fs.rmdirSync(path.join(b.path, 'stranger'));
      assert.equal(b.mkdir('d').ok, true);
      assert.equal(b.checkBeforeMutation('d/y'), null);
      fs.rmdirSync(path.join(b.path, 'd'));
      fs.mkdirSync(path.join(b.path, 'd')); // replaced: same name, new identity
      assert.match(b.checkBeforeMutation('d/y') ?? '', /registered parent identity changed/);
      const r = b.mkdir('d/y');
      assert.equal(r.ok, false, 'no mutation after a failed check');
      assert.equal(fs.existsSync(path.join(b.path, 'd', 'y')), false);
      void s;
    }));
  await t.test('a duplicate name is refused', () =>
    withBase(async (b) => {
      assert.equal(b.mkdir('d').ok, true);
      assert.match(b.checkBeforeMutation('d') ?? '', /already registered/);
    }));
  await t.test('base or temporary-folder identity change, or an uninspectable ancestor, stops every mutation', () =>
    withBase(async (b, s) => {
      s.f.lstatError.set(path.dirname(s.temp), 'EACCES');
      assert.match(b.checkBeforeMutation('x') ?? '', /temporary-folder ancestor cannot be inspected/);
      s.f.lstatError.clear();
      s.f.lstatError.set(b.path, 'EPERM');
      assert.match(b.mkdir('x').ok ? '' : 'refused', /refused/);
      s.f.lstatError.clear();
      const moved = `${b.path}-moved`;
      fs.renameSync(b.path, moved);
      fs.mkdirSync(b.path);
      assert.match(b.checkBeforeMutation('x') ?? '', /fixture base identity changed/);
      fs.rmdirSync(b.path);
      fs.renameSync(moved, b.path);
      assert.equal(b.checkBeforeMutation('x'), null);
    }));
  await t.test('files: exclusive creation, registered with identity', () =>
    withBase(async (b) => {
      const r = b.createFile('f.txt', exclusiveWrite('x'));
      assert.equal(r.ok, true);
      const again = b.createFile('f.txt', exclusiveWrite('y'));
      assert.equal(again.ok, false);
      assert.equal(fs.readFileSync(b.abs('f.txt'), 'utf8'), 'x');
    }));
});

test('S3-L39 links: only to a registered sibling of the same folder (never a volume, drive root or real folder)', () =>
  withBase(async (b) => {
    const mk = (target: string, link: string) => fs.symlinkSync(target, link, 'dir');
    assert.match((b.junction('j', 'nothere', mk) as { reason: string }).reason, /not a registered directory/);
    assert.equal(b.mkdir('sib').ok, true);
    assert.equal(b.mkdir('p').ok, true);
    assert.match((b.junction('p/j', 'sib', mk) as { reason: string }).reason, /only to a sibling/);
    assert.match((b.junction('j', '/', mk) as { reason: string }).reason, /sibling|not a registered/);
    fs.mkdirSync(b.abs('unreg'));
    assert.match((b.junction('j', 'unreg', mk) as { reason: string }).reason, /not a registered directory/);
    fs.rmdirSync(b.abs('unreg'));
    const ok = b.junction('j', 'sib', mk);
    assert.equal(ok.ok, true);
    assert.equal(b.registered().find((o) => o.rel === 'j')?.kind, 'junction');
  }));

test('S3-L39 helper targets: direct children with the native name rule; the Node mirror agrees', () =>
  withBase(async (b) => {
    for (const bad of ['a.b', 'x'.repeat(33), 'a/b', '..']) assert.equal(b.helperTarget(bad).ok, false, bad);
    const r = b.helperTarget('wr');
    assert.equal(r.ok, true);
    assert.equal(helperTargetInsideBase(b, (r as { target: string }).target), true);
    assert.equal(helperTargetInsideBase(b, path.join(b.path, 'x', 'wr')), false);
    assert.equal(helperTargetInsideBase(b, path.join(path.dirname(b.path), 'wr')), false);
    assert.equal(b.registerHelperResult('wr', 'private', null), null, 'nothing created: nothing registered');
    fs.mkdirSync(b.abs('wr'));
    assert.equal(b.registerHelperResult('wr', 'empty-dacl', null)?.descriptor, 'empty-dacl');
  }));

test('S3-L39 test-owned child processes re-apply the same checks from a snapshot', () =>
  withBase(async (b, s) => {
    assert.equal(b.mkdir('d').ok, true);
    const snap = b.snapshot();
    const r = restoreFixtureBase(JSON.parse(JSON.stringify(snap)), s.ports);
    assert.equal(r.ok, true);
    const child = (r as { ok: true; base: import('../native-s3/support/boundary.ts').FixtureBase }).base;
    assert.equal(child.mkdir('d/e').ok, true);
    fs.rmdirSync(child.abs('d/e'));
    assert.equal(restoreFixtureBase({ ...snap, path: path.join(s.temp, 'not-a-base') }, s.ports).ok, false);
    const changed = { ...snap, identity: { ...snap.identity, ino: '1' } };
    const r2 = restoreFixtureBase(changed, s.ports);
    assert.equal(r2.ok, false);
    assert.match((r2 as { reason: string }).reason, /identity changed/);
  }));
