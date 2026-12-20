/**
 * S31: design R run container and case bases (Assignment 005B.3F.2; plan
 * 005B.3F.1A section 1.3): intent before creation, registration only from
 * the helper's own complete result, identity re-observed before use,
 * parent-first verification, non-recursive identity-checked removal with
 * the container last (T-06, T-07, T-09, T-14), the two-level
 * reconciliation and completion classes, and the %LOCALAPPDATA% inventory.
 * EC-2 only: a simulated helper (mkdir plus a protocol-shaped result) on
 * POSIX folders; nothing here is Windows or NTFS evidence.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { classifyLeftovers, LEGACY_TEMP_MARK, localFixtureInventory } from '../native-s3/cases/stage-e.ts';
import type { LedgerEvent } from '../native-s3/support/boundary.ts';
import { cleanupBase } from '../native-s3/support/cleanup.ts';
import { type BaseAccount, type ContainerAccount, decideCompletion, type InventoryResult, reconcileInventory } from '../native-s3/support/completion.ts';
import { cleanupContainer, containerNameOk, caseBaseNameOk, createCaseBase, createRunContainer, listOwnContainer, type RunContainer, verifyLocalParent } from '../native-s3/support/container.ts';
import { type CaseRecord, emptyAccounting, type LeftItem } from '../native-s3/support/evidence.ts';
import { type Call, containerSim, fakeTemp, type FakeWinNode, fakeWinInventory, faults, posixContainerPorts, removeTemp, winChain } from './support/native-fixture-ports.ts';
import { OwnedTree } from './support/owned-tree.ts';
import { sfs } from './support/sim-namespace.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

async function setup(mod: (s: { f: ReturnType<typeof faults>; sim: ReturnType<typeof containerSim>; local: string }) => void = () => undefined) {
  const root = fakeTemp();
  const local = path.join(root, 'L');
  sfs.mkdirSync(local);
  const f = faults();
  const sim = containerSim();
  mod({ f, sim, local });
  const calls: Call[] = [];
  const ports = posixContainerPorts(local, f, sim, calls);
  const events: LedgerEvent[] = [];
  const ledger = { append: (e: LedgerEvent) => events.push(e) };
  const v = await verifyLocalParent(ports);
  assert.equal(v.ok, true, v.ok ? '' : v.reason);
  const parent = (v as Extract<typeof v, { ok: true }>).v.local;
  /** Test teardown only: removes whatever the case left (never recursive). */
  const done = () => {
    for (const c of sfs.existsSync(local) ? sfs.readdirSync(local) : []) {
      const p = path.join(local, c);
      for (const b of sfs.readdirSync(p)) {
        for (const x of sfs.readdirSync(path.join(p, b))) sfs.rmdirSync(path.join(p, b, x));
        sfs.rmdirSync(path.join(p, b));
      }
      sfs.rmdirSync(p);
    }
    sfs.rmdirSync(local);
    removeTemp(root);
  };
  return { root, local, f, sim, ports, calls, events, ledger, parent, done };
}

const removePorts = (s: Awaited<ReturnType<typeof setup>>) => ({ lstat: s.ports.lstat, attributes: s.ports.attributes, rmdir: s.ports.rmdir });
const listPorts = (s: Awaited<ReturnType<typeof setup>>) => ({ lstat: s.ports.lstat, attributes: s.ports.attributes, readdir: (p: string) => sfs.readdirSync(p) });
/** A-027-04: every process confirmed ended, every base removed. */
const SETTLED = { processesUnsettled: null, everyBaseRemoved: true } as const;

test('run container: intent first, one private creation authorized with the whole chain, registered only from the helper result', async () => {
  const s = await setup();
  try {
    const r = await createRunContainer(s.ports, s.parent, s.ledger);
    assert.equal(r.ok, true, r.ok ? '' : r.reason);
    const c = (r as { container: RunContainer }).container;
    assert.ok(containerNameOk(c.name) && c.path === path.join(s.local, c.name));
    assert.equal(c.provenance, 'created');
    assert.equal(c.basis, 'helper-result');
    assert.deepEqual(s.events.map((e) => e.event), ['container-intent', 'container-registered'], 'intent before creation, registration after the result');
    assert.deepEqual(s.sim.requests, [{ target: c.path, chain: s.local.split('/').length }], 'the helper is authorized with every component down to Local');
    assert.ok(!s.calls.some((x) => x.op === 'mkdir'), 'Node never creates the container: only the helper does');
    // T-14: removed last, only empty, only with the registered identity.
    const cl = await cleanupContainer(c, removePorts(s), SETTLED, s.ledger);
    assert.deepEqual(cl, { container: c.name, removed: true, reason: null, boundaryFailed: false });
    assert.equal(sfs.existsSync(c.path), false);
    assert.equal(s.events.at(-1)!.event, 'container-cleanup');
  } finally {
    s.done();
  }
});

test('T-06 an existing container name is never used, adopted or removed; T-07 an interrupted creation registers nothing and authorizes no removal', async () => {
  const cases: [string, 'refused-exists' | 'interrupted' | 'interrupted-after-create' | 'unverifiable' | 'replace-after' | 'dirty-exchange' | 'not-started', RegExp, 'none' | 'observed' | 'unknown', boolean][] = [
    ['name collision', 'refused-exists', /name collision \(exists\)/, 'none', false],
    ['interrupted, nothing created', 'interrupted', /creation interrupted: no complete helper result/, 'none', false],
    ['interrupted after the folder appeared', 'interrupted-after-create', /creation interrupted/, 'unknown', false],
    ['created-unverifiable', 'unverifiable', /created-unverifiable/, 'observed', false],
    ['replaced after the helper reported it', 'replace-after', /identity replacement/, 'observed', false],
    ['exchange not clean', 'dirty-exchange', /exchange was not clean/, 'unknown', false],
    ['helper never started', 'not-started', /could not be started/, 'none', true],
  ];
  for (const [label, mode, re, unproven, harness] of cases) {
    const s = await setup(({ sim }) => sim.mode.set('br-s3-', mode));
    try {
      const r = await createRunContainer(s.ports, s.parent, s.ledger);
      assert.equal(r.ok, false, label);
      const no = r as Extract<typeof r, { ok: false }>;
      assert.match(no.reason, re, label);
      assert.equal(no.created, null, `${label}: nothing registered as created`);
      assert.equal(no.harness, harness, label);
      assert.equal(no.unproven === null ? 'none' : no.unproven.provenance, unproven, label);
      assert.ok(!s.events.some((e) => e.event === 'container-registered'), `${label}: no registration`);
      assert.equal(s.events[0]!.event, 'container-intent', `${label}: the intent was recorded first`);
      // Nothing removes it: the cleanup refuses a container without created provenance.
      if (no.unproven !== null) {
        const fake: RunContainer = { ...s.parent, chain: [...s.parent.chain, { path: s.parent.path, identity: s.parent.identity }], path: no.unproven.path, identity: s.parent.identity, name: no.unproven.name, provenance: no.unproven.provenance, basis: 'test' };
        const cl = await cleanupContainer(fake, removePorts(s), SETTLED);
        assert.equal(cl.removed, false);
        assert.match(cl.reason ?? '', /not proven created by this run/);
        assert.equal(sfs.existsSync(no.unproven.path), true, `${label}: left in place`);
        assert.equal((await listOwnContainer(fake, listPorts(s))).status, 'unavailable', 'never listed either');
      }
    } finally {
      s.done();
    }
  }
  // A pre-existing folder at the random name (the simulated helper refuses with exists): nothing inside is touched.
  const s = await setup();
  try {
    const pre = path.join(s.local, `br-s3-${'sim001'}${'x'.repeat(18)}`);
    sfs.mkdirSync(pre);
    sfs.mkdirSync(path.join(pre, 'keep'));
    s.sim.mode.set(pre, 'refused-exists');
    const r = await createRunContainer(s.ports, s.parent, s.ledger);
    assert.equal(r.ok, false);
    assert.ok(sfs.existsSync(path.join(pre, 'keep')), 'never entered, changed or removed');
  } finally {
    s.done();
  }
});

test('verification after creation fails: the empty container this run created is registered and removed by the cleanup rules', async () => {
  const s = await setup(({ sim }) => sim.mode.set('br-s3-', 'verify-failed'));
  try {
    const r = await createRunContainer(s.ports, s.parent, s.ledger);
    assert.equal(r.ok, false);
    const no = r as Extract<typeof r, { ok: false }>;
    assert.match(no.reason, /verification failed \(extra-entry\)/);
    assert.ok(no.created !== null && no.created.provenance === 'created');
    const cl = await cleanupContainer(no.created!, removePorts(s), SETTLED, s.ledger);
    assert.equal(cl.removed, true);
  } finally {
    s.done();
  }
});

test('case bases: private, inside this run container only; container identity replacement before base creation refuses', async () => {
  const s = await setup();
  try {
    const r = await createRunContainer(s.ports, s.parent, s.ledger);
    const c = (r as { container: RunContainer }).container;
    const b = await createCaseBase(s.ports, c, s.ledger);
    assert.equal(b.ok, true, b.ok ? '' : b.reason);
    const base = (b as { base: import('../native-s3/support/boundary.ts').FixtureBase }).base;
    assert.ok(caseBaseNameOk(base.name) && path.dirname(base.path) === c.path);
    assert.deepEqual(s.events.map((e) => e.event), ['container-intent', 'container-registered', 'base-intent', 'base-registered']);
    assert.equal((s.events[2] as { container?: string }).container, c.name, 'the base intent names its container');
    assert.equal(s.sim.requests[1]!.chain, s.sim.requests[0]!.chain + 1, 'the base helper is authorized with the chain down to the container');
    // A routine object inside the base, then the base removed through the existing cleanup, then the container last.
    assert.equal(base.mkdir('w02').ok, true);
    const out = await cleanupBase(base, s.ports);
    assert.equal(out.complete, true, JSON.stringify(out.left));
    assert.equal((await cleanupContainer(c, removePorts(s), SETTLED)).removed, true);
    // Identity replacement of the container before the next base.
    const r2 = await createRunContainer(s.ports, s.parent, s.ledger);
    const c2 = (r2 as { container: RunContainer }).container;
    sfs.rmdirSync(c2.path);
    sfs.mkdirSync(c2.path);
    const before = s.sim.requests.length;
    const b2 = await createCaseBase(s.ports, c2, s.ledger);
    assert.equal(b2.ok, false);
    assert.match((b2 as { reason: string }).reason, /case base not created: the run container or its chain identity changed/);
    assert.equal(s.sim.requests.length, before, 'no helper started');
    assert.deepEqual(sfs.readdirSync(c2.path), [], 'nothing created in the replaced container');
    const cl = await cleanupContainer(c2, removePorts(s), SETTLED);
    assert.equal(cl.removed, false, 'T-09: no removal at an identity mismatch');
    assert.match(cl.reason ?? '', /the run container is not the object established before \(identity changed\)/);
    // A container without created provenance never receives a base.
    const b3 = await createCaseBase(s.ports, { ...c2, provenance: 'observed' }, s.ledger);
    assert.match((b3 as { reason: string }).reason, /not proven created by this run/);
  } finally {
    s.done();
  }
});

test('T-14 the run container is removed last, only empty, only when every base was removed; an unknown child keeps it and is never listed for removal', async () => {
  const s = await setup();
  try {
    const c = ((await createRunContainer(s.ports, s.parent, s.ledger)) as { container: RunContainer }).container;
    const kept = await cleanupContainer(c, removePorts(s), { ...SETTLED, everyBaseRemoved: false }, s.ledger);
    assert.deepEqual(kept, { container: c.name, removed: false, reason: 'contains objects that were left in place; not removed', boundaryFailed: false });
    sfs.mkdirSync(path.join(c.path, 'unknown'));
    const calls0 = s.calls.length;
    const r = await cleanupContainer(c, removePorts(s), SETTLED, s.ledger);
    assert.equal(r.removed, false);
    assert.match(r.reason ?? '', /not empty: it holds an entry this run did not create/);
    assert.ok(sfs.existsSync(path.join(c.path, 'unknown')), 'the unknown child is untouched');
    assert.deepEqual(s.calls.slice(calls0).filter((x) => x.op === 'rmdir').map((x) => x.path), [c.path], 'one non-recursive rmdir of the container itself');
    // The case-base level listing of the reconciliation then sees it.
    const listing = await listOwnContainer(c, listPorts(s), r);
    assert.deepEqual(listing, { status: 'collected', names: ['unknown'] });
    const rec = reconcileInventory({ createsFixtures: true, before: { status: 'collected', names: [] }, after: { status: 'collected', names: [c.name] }, bases: [], left: [{ base: c.name, container: c.name, rel: '', reason: r.reason! }], vanished: 0, container: { name: c.name, status: 'left', reason: r.reason }, containerChildren: listing });
    assert.equal(rec.ok, false);
    assert.ok(rec.problems.some((p) => /unknown entry unknown in the run container/.test(p)));
    // Parent-first: an uninspectable Local chain keeps the container.
    sfs.rmdirSync(path.join(c.path, 'unknown'));
    s.f.lstatError.set(s.local, 'EACCES');
    const r2 = await cleanupContainer(c, removePorts(s), SETTLED);
    assert.match(r2.reason ?? '', /Local chain cannot be inspected/);
    assert.equal(r2.boundaryFailed, true);
    s.f.lstatError.clear();
    s.f.reparse.add(c.path);
    const r3 = await cleanupContainer(c, removePorts(s), SETTLED);
    assert.match(r3.reason ?? '', /probe did not confirm/);
    s.f.reparse.clear();
    assert.equal((await cleanupContainer(c, removePorts(s), SETTLED)).removed, true);
  } finally {
    s.done();
  }
});

test('the layout preflight refuses before anything is created when Local is too long for the 100-unit limit', async () => {
  const s = await setup();
  try {
    const long = { ...s.parent, path: `/${'x'.repeat(33)}` };
    const r = await createRunContainer(s.ports, long, s.ledger);
    assert.equal(r.ok, false);
    assert.match((r as { reason: string }).reason, /does not fit the 100-unit limit .*34 units; longest target 101; at most 33 supported/);
    assert.deepEqual(s.events, [], 'no intent, no creation');
    assert.equal(s.sim.requests.length, 0);
  } finally {
    s.done();
  }
});

test('stage D creates its own new container: every run asks for a fresh random name, never the earlier run container', async () => {
  const s = await setup();
  try {
    const first = ((await createRunContainer(s.ports, s.parent, s.ledger)) as { container: RunContainer }).container;
    const second = ((await createRunContainer(s.ports, s.parent, s.ledger)) as { container: RunContainer }).container;
    assert.notEqual(first.name, second.name);
    // The runner never accepts a container from outside: createRunContainer is its only source, called once per stage C or D run.
    const run = hostFs.readFileSync(nodePath.resolve(import.meta.dirname, '..', '..', 'tools', 'native-s3', 'run.ts'), 'utf8');
    assert.equal((run.match(/createRunContainer\(/g) ?? []).length, 1);
    assert.doesNotMatch(run, /verifyTemp|createFixtureBase|os\.tmpdir|restoreFixtureBase/, 'no %TEMP% fixture path and no adoption of an earlier base or container');
    assert.match(run, /createsFixtures && before\.length > 0\) preStop = \{ kind: 'earlier-fixtures'/, 'stages C and D refuse while any earlier container (stage C\'s included) remains');
    for (const c of [first, second]) await cleanupContainer(c, removePorts(s), SETTLED);
  } finally {
    s.done();
  }
});

// ---------------------------------------------------------------- reconciliation and completion

const rec = (over: Partial<CaseRecord> = {}): CaseRecord => ({ id: 'S3-W30', title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0, ...over });
const C = 'br-s3-' + 'c'.repeat(24);
const B = 'b-' + 'b'.repeat(24);
const coll = (names: string[]): InventoryResult => ({ status: 'collected', names });

function decide(o: { container: ContainerAccount | null; bases: BaseAccount[]; left?: LeftItem[]; runLeft?: LeftItem[]; before?: string[]; after: string[]; children?: InventoryResult; cases?: CaseRecord[]; runProblem?: { kind: 'blocked' | 'harness'; detail: string } }) {
  const runLeft = o.runLeft ?? [];
  const r = reconcileInventory({ createsFixtures: true, before: coll(o.before ?? []), after: coll(o.after), bases: o.bases, left: [...(o.left ?? []), ...runLeft], vanished: 0, container: o.container, containerChildren: o.children ?? { status: 'not-applicable' } });
  return { r, d: decideCompletion({ cases: o.cases ?? [rec()], preStop: null, reconciliation: r, unresolvedProcesses: [], runLeft, runProblem: o.runProblem ?? null }) };
}

test('two-level reconciliation: container level and case-base level; unknown, missing or contradictory never give exit 0 or 6', () => {
  // Clean: the container and its base removed.
  assert.equal(decide({ container: { name: C, status: 'removed', reason: null }, bases: [{ name: B, caseId: 'S3-W30', status: 'removed' }], after: [] }).d.exitCode, 0);
  // Earlier containers stay (never removed by this run) and count as historical.
  const h = decide({ container: { name: C, status: 'removed', reason: null }, bases: [], before: ['br-s3-old'], after: ['br-s3-old'] });
  assert.deepEqual([h.r.ok, h.r.historical], [true, ['br-s3-old']]);
  const bad: [string, Parameters<typeof decide>[0], RegExp][] = [
    ['container recorded removed but present', { container: { name: C, status: 'removed', reason: null }, bases: [], after: [C] }, /recorded as removed but is still present/],
    ['container recorded left but missing', { container: { name: C, status: 'left', reason: 'x' }, bases: [], after: [], runLeft: [{ base: C, container: C, rel: '', reason: 'x' }] }, /preserved but is missing/],
    ['a new unknown container', { container: { name: C, status: 'removed', reason: null }, bases: [], after: ['br-s3-zzz'] }, /unexpected fixture container br-s3-zzz/],
    ['an earlier container disappeared', { container: { name: C, status: 'removed', reason: null }, bases: [], before: ['br-s3-old'], after: [] }, /earlier fixture container br-s3-old disappeared/],
    ['container already present before', { container: { name: C, status: 'removed', reason: null }, bases: [], before: [C], after: [] }, /already present before this run created it/],
    ['container unaccounted', { container: { name: C, status: 'unaccounted', reason: null }, bases: [], after: [C] }, /run container .* has no cleanup account/],
    ['removed container but a base not removed', { container: { name: C, status: 'removed', reason: null }, bases: [{ name: B, caseId: 'S3-W30', status: 'left' }], after: [], left: [{ base: B, container: C, rel: 'x', reason: 'r' }] }, /not every case base is/],
    ['bases without any container', { container: null, bases: [{ name: B, caseId: 'S3-W30', status: 'removed' }], after: [] }, /no run container is/],
    ['base recorded removed but still inside', { container: { name: C, status: 'left', reason: 'contains objects that were left in place; not removed' }, bases: [{ name: B, caseId: 'S3-W30', status: 'removed' }], after: [C], runLeft: [{ base: C, container: C, rel: '', reason: 'contains objects that were left in place; not removed' }], children: coll([B]) }, /recorded as removed but is still present in the run container/],
    ['container kept but not listed', { container: { name: C, status: 'left', reason: 'r' }, bases: [], after: [C], runLeft: [{ base: C, container: C, rel: '', reason: 'r' }] }, /case-base listing was not taken/],
  ];
  for (const [label, o, re] of bad) {
    const { r, d } = decide(o);
    assert.equal(r.ok, false, label);
    assert.ok(r.problems.some((p) => re.test(p)), `${label}: ${r.problems.join(' | ')}`);
    assert.ok(d.exitCode !== 0 && d.exitCode !== 6, `${label}: exit ${d.exitCode}`);
  }
  // A container listing that cannot be collected is a harness error (exit 1), never "none".
  const u = decide({ container: { name: C, status: 'left', reason: 'r' }, bases: [], after: [C], runLeft: [{ base: C, container: C, rel: '', reason: 'r' }], children: { status: 'unavailable', reason: 'EACCES' } });
  assert.equal(u.d.exitCode, 1);
});

test('completion with a run container: exit 6 only for a container holding only declared preserved helper output; run problems are 4 or 1', () => {
  const contains = 'contains objects that were left in place; not removed';
  const leftItem: LeftItem = { base: B, container: C, rel: 'w12a', reason: 'not removed: not proven created by this run (observed: x)', caseId: 'S3-W12', path: 'p', provenance: 'observed', declared: true };
  const baseItem: LeftItem = { base: B, container: C, rel: '', reason: 'contains an object that was left in place', caseId: 'S3-W12', path: 'p', declared: true };
  const caseRec = rec({ id: 'S3-W12', fixtures: { ...emptyAccounting(), left: [leftItem, baseItem] }, cleanupError: 'fixture left in place: x' });
  const base = { container: { name: C, status: 'left' as const, reason: contains }, bases: [{ name: B, caseId: 'S3-W12', status: 'left' as const }], left: [leftItem, baseItem], after: [C], children: coll([B]), cases: [caseRec] };
  assert.equal(decide({ ...base, runLeft: [{ base: C, container: C, rel: '', reason: contains, provenance: 'created', path: 'c', declared: true }] }).d.exitCode, 6);
  assert.equal(decide({ ...base, runLeft: [{ base: C, container: C, rel: '', reason: contains, provenance: 'created', path: 'c', declared: false }] }).d.exitCode, 3, 'an undeclared container record');
  assert.equal(decide({ ...base, runLeft: [{ base: C, container: C, rel: '', reason: 'removal refused (EPERM); permissions and attributes are never changed to force it', path: 'c', declared: true }] }).d.exitCode, 3, 'left for another reason');
  // Run-level problems: never a pass.
  const none = { container: null, bases: [], after: [] };
  const notRun = rec({ evidence: 'not-run', outcome: 'SKIP' });
  assert.equal(decide({ ...none, cases: [notRun], runProblem: { kind: 'blocked', detail: 'Local: G10 FAIL' } }).d.exitCode, 4);
  assert.equal(decide({ ...none, cases: [notRun], runProblem: { kind: 'harness', detail: 'helper not started' } }).d.exitCode, 1);
  // An interrupted container (unknown provenance) is left, undeclared: exit 3 before "blocked".
  const unk: LeftItem = { base: C, container: C, rel: '', reason: 'not removed: interrupted creation', provenance: 'unknown', path: 'c', declared: false };
  assert.equal(decide({ container: { name: C, status: 'left', reason: 'interrupted' }, bases: [], after: [C], runLeft: [unk], children: coll([]), cases: [notRun], runProblem: { kind: 'blocked', detail: 'interrupted' } }).d.exitCode, 3);
});

// ---------------------------------------------------------------- inventory (stage E and the C/D precondition)

test('inventory: %LOCALAPPDATA%\\br-s3-* plus legacy %TEMP%\\br-s3-* names; source disagreement or a failed listing is unavailable, never "none"', async () => {
  const L = 'C:\\Users\\abcdefgh\\AppData\\Local';
  const T = `${L}\\Temp`;
  const world = (o: { local?: FakeWinNode; temp?: FakeWinNode } = {}) => ({ ...winChain(L, { entries: ['br-s3-a', 'Boardroom', 'other'], ...o.local }), [T]: { entries: ['br-s3-old', 'x'], ...o.temp } });
  const inv = (nodes: Record<string, FakeWinNode>, env: string | undefined = L, known: string | null = L, temp = T) => localFixtureInventory(fakeWinInventory(nodes, { env, known, temp }));
  const r0 = await inv(world()); // 005B.3F.3D: blocking names only (the classification fields are covered by s36)
  assert.deepEqual(r0.status === 'collected' ? { status: r0.status, names: r0.names } : r0, { status: 'collected', names: ['br-s3-a', `${LEGACY_TEMP_MARK}br-s3-old`] });
  assert.deepEqual(await inv(world(), L, 'C:\\Users\\other\\AppData\\Local'), { status: 'unavailable', reason: 'Local folder: the two sources of the Local folder disagree (LOCALAPPDATA versus the known-folder API); nothing is created' });
  assert.equal((await inv(world(), '')).status, 'unavailable', 'LOCALAPPDATA not set');
  assert.equal((await inv(world(), L, null)).status, 'unavailable');
  assert.deepEqual(await inv(world(), L, L, 'C:\\nowhere'), { status: 'unavailable', reason: 'legacy %TEMP% (historical accounting only): the probe did not confirm the legacy %TEMP% folder as a plain directory (second detection: no answer); nothing beneath it is inspected; never listed' });
  assert.deepEqual(await inv(world({ local: { readdirError: 'EACCES' } })), { status: 'unavailable', reason: 'the Local folder: listing failed (EACCES)' });
});

test('stage E classification: earlier containers and their records are reported, never claimed, adopted or removed', () => {
  // Run folders are host evidence read by the runner's own file code: a host scratch tree (A-028-01, A-028-05).
  const t = OwnedTree.create('br-s3ev-');
  const out = t.root;
  try {
    const run = nodePath.join(out, 'C-20261220T000000Z');
    t.mkdir(run);
    t.createFile(nodePath.join(run, 'ledger.jsonl'), `${JSON.stringify({ event: 'container-intent', container: C })}\n${JSON.stringify({ event: 'base-intent', base: B, container: C })}\n`);
    t.createFile(nodePath.join(run, 'local-detail.json'), JSON.stringify({ exitCode: 6, fixtures: { left: [{ base: B, container: C, rel: 'w12a', declared: true }], runLeft: [{ base: C, container: C, rel: '', declared: true }] } }));
    const legacy = nodePath.join(out, 'D-20261219T000000Z');
    t.mkdir(legacy);
    t.createFile(nodePath.join(legacy, 'ledger.jsonl'), `${JSON.stringify({ event: 'base-intent', base: 'br-s3-legacy' })}\n`);
    const got = classifyLeftovers([C, `${LEGACY_TEMP_MARK}br-s3-legacy`, 'br-s3-unknown'], out, null);
    assert.deepEqual(got, [
      { name: C, account: 'declared', run: 'C-20261220T000000Z' },
      { name: `${LEGACY_TEMP_MARK}br-s3-legacy`, account: 'left', run: 'D-20261219T000000Z' },
      { name: 'br-s3-unknown', account: 'unrecorded', run: null },
    ]);
  } finally {
    t.settle();
  }
});
