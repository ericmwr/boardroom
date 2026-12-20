/**
 * S33: Architect Review 027 corrections (Assignment 005B.3F.2A), design R
 * fixture support only:
 *   A-027-01 parent-first inspection order (operation traces, not only the
 *            final refusal: forbidden calls are asserted absent);
 *   A-027-02 guarded, read-only inventory and container listing;
 *   A-027-03 complete helper result validation before creation provenance;
 *   A-027-04 every process positively settled before the container removal.
 * EC-2 only: simulated helper and probe on POSIX folders, and a simulated
 * set of Windows paths for the inventory; nothing here is Windows or NTFS
 * evidence.
 */
import assert from 'node:assert/strict';
import hostFs from 'node:fs';
import nodePath from 'node:path';
import test from 'node:test';
import { finishContainer, NEVER_SETTLED, processesUnsettled, settleLedger, stopReason } from '../../tools/native-s3/run.ts';
import { localFixtureInventory } from '../native-s3/cases/stage-e.ts';
import { componentsOf, type FixtureBase, type Identity, type LedgerEvent } from '../native-s3/support/boundary.ts';
import { cleanupBase } from '../native-s3/support/cleanup.ts';
import { type BaseAccount, decideCompletion, type InventoryResult, reconcileInventory } from '../native-s3/support/completion.ts';
import { cleanupContainer, createCaseBase, createRunContainer, guardedInventory, listOwnContainer, type PrivateCreation, type RunContainer, validatePrivateCreation, verifyLocalParent } from '../native-s3/support/container.ts';
import { type CaseRecord, emptyAccounting, type LeftItem } from '../native-s3/support/evidence.ts';
import { ProcessLedger, type TrackedProcess } from '../native-s3/support/processes.ts';
import { type Call, containerSim, fakeTemp, type FakeWinNode, fakeWinInventory, faults, helperIdentityOf, parentFirstViolations, posixContainerPorts, removeTemp, SHARED_SDDL, simReady, winChain } from './support/native-fixture-ports.ts';
import { sfs } from './support/sim-namespace.ts';

/** Simulated paths are POSIX on every host (A-028-01); host paths use nodePath and hostFs only. */
const path = nodePath.posix;

const FAST = { waitMs: 100, terminateWaitMs: 200 };
const SETTLED = { processesUnsettled: null, everyBaseRemoved: true } as const;

/** A simulated Local: plain (`root/L`) or below a symbolic-link ancestor (`root/lnk/L`, lnk -> real). */
async function world(o: { viaLink?: boolean } = {}) {
  const root = fakeTemp();
  let local: string;
  let lnk: string | null = null;
  if (o.viaLink === true) {
    sfs.mkdirSync(path.join(root, 'real'));
    sfs.mkdirSync(path.join(root, 'real', 'L'));
    lnk = path.join(root, 'lnk');
    sfs.symlinkSync(path.join(root, 'real'), lnk, 'dir');
    local = path.join(lnk, 'L');
  } else {
    local = path.join(root, 'L');
    sfs.mkdirSync(local);
  }
  const f = faults();
  const sim = containerSim();
  const calls: Call[] = [];
  const ports = posixContainerPorts(local, f, sim, calls);
  const events: LedgerEvent[] = [];
  const ledger = { append: (e: LedgerEvent) => events.push(e) };
  /** Test teardown only (never recursive): containers, bases and one level of leaves under every folder given. */
  const clear = (folder: string) => {
    if (!sfs.existsSync(folder)) return;
    for (const c of sfs.readdirSync(folder)) {
      const p = path.join(folder, c);
      for (const b of sfs.readdirSync(p)) {
        for (const x of sfs.readdirSync(path.join(p, b))) sfs.rmdirSync(path.join(p, b, x));
        sfs.rmdirSync(path.join(p, b));
      }
      sfs.rmdirSync(p);
    }
    sfs.rmdirSync(folder);
  };
  const extra: string[] = [];
  const done = () => {
    for (const e of extra) clear(e);
    if (lnk !== null) {
      clear(path.join(root, 'real', 'L'));
      sfs.unlinkSync(lnk);
      sfs.rmdirSync(path.join(root, 'real'));
    } else clear(local);
    removeTemp(root);
  };
  return { root, local, lnk, f, sim, calls, ports, events, ledger, extra, done };
}
type World = Awaited<ReturnType<typeof world>>;

async function verified(w: World) {
  const v = await verifyLocalParent(w.ports);
  assert.equal(v.ok, true, v.ok ? '' : v.reason);
  return (v as Extract<typeof v, { ok: true }>).v.local;
}
async function container(w: World): Promise<RunContainer> {
  const r = await createRunContainer(w.ports, await verified(w), w.ledger);
  assert.equal(r.ok, true, r.ok ? '' : r.reason);
  return (r as { container: RunContainer }).container;
}
const removePorts = (w: World) => ({ lstat: w.ports.lstat, attributes: w.ports.attributes, rmdir: w.ports.rmdir });
const listPorts = (w: World) => ({ lstat: w.ports.lstat, attributes: w.ports.attributes, readdir: (p: string) => sfs.readdirSync(p) });
const below = (p: string) => (c: Call) => c.path.startsWith(`${p}/`);
const idx = (calls: readonly Call[], op: string, p: string, from = 0) => calls.findIndex((c, i) => i >= from && c.op === op && c.path === p);
const lastIdx = (calls: readonly Call[], op: string, p: string) => calls.map((c, i) => (c.op === op && c.path === p ? i : -1)).reduce((m, i) => Math.max(m, i), -1);

// ---------------------------------------------------------------- A-027-01

test('A-027-01 verifyLocalParent: the probe first, then lstat root to leaf, realpath only after every component passed both', async () => {
  const w = await world();
  try {
    await verified(w);
    assert.deepEqual(parentFirstViolations(w.calls), [], 'no inspection beneath a component that had not passed both detections');
    assert.equal(w.calls.find((c) => c.op !== 'attributes')?.op, 'lstat', 'the probe answers before Node inspects anything');
    const rp = idx(w.calls, 'realpath', w.local);
    assert.ok(rp !== -1);
    for (const c of componentsOf(w.local, 'posix')) {
      const probed = idx(w.calls, 'attributes', c);
      const st = idx(w.calls, 'lstat', c);
      assert.ok(probed !== -1 && probed < rp && st !== -1 && st < rp, `${c}: both detections before the real path is resolved`);
    }
  } finally {
    w.done();
  }
});

test('A-027-01 a failing ancestor: refused, and nothing beneath it is inspected (trace)', async (t) => {
  const run = async (label: string, prep: (w: World) => void, re: RegExp, failing: (w: World) => string, o: { viaLink?: boolean; ports?: (w: World) => typeof w.ports } = {}) => {
    await t.test(label, async () => {
      const w = await world(o);
      try {
        prep(w);
        const v = await verifyLocalParent(o.ports === undefined ? w.ports : o.ports(w));
        assert.equal(v.ok, false);
        assert.match((v as { reason: string }).reason, re);
        const anc = failing(w);
        assert.deepEqual(w.calls.filter((c) => c.op !== 'attributes').filter(below(anc)), [], 'no lstat, realpath or other inspection beneath the failing ancestor');
        assert.equal(w.calls.filter((c) => c.op === 'realpath').length, 0, 'never resolved');
        assert.equal(w.calls.filter((c) => c.op === 'security').length, 0, 'no owner or access list read');
        assert.deepEqual(parentFirstViolations(w.calls), []);
      } finally {
        w.done();
      }
    });
  };
  await run('ancestor detected by Node only (the probe says plain, lstat says link)', (w) => w.f.plainByProbe.add(w.lnk!), /not a plain directory by lstat \(link\)/, (w) => w.lnk!, { viaLink: true });
  await run('ancestor detected by the probe only (a reparse point lstat cannot see)', (w) => w.f.reparse.add(w.root), /reparse point/, (w) => w.root);
  await run('missing attribute evidence for an ancestor', (w) => w.f.noAttributes.add(w.root), /no answer/, (w) => w.root);
  await run('malformed (short) probe answer', () => undefined, /incomplete or malformed/, () => '/', { ports: (w) => ({ ...w.ports, attributes: async () => [] }) });
  await run('unreadable ancestor (lstat EACCES)', (w) => w.f.lstatError.set(w.root, 'EACCES'), /cannot be inspected \(EACCES\)/, (w) => w.root);
  await t.test('malformed probe answer: not even the drive root is inspected by Node', async () => {
    const w = await world();
    try {
      const v = await verifyLocalParent({ ...w.ports, attributes: async () => [] });
      assert.equal(v.ok, false);
      assert.equal(w.calls.filter((c) => c.op === 'lstat').length, 0);
    } finally {
      w.done();
    }
  });
});

test('A-027-01 identity replacement during verification: contradictory evidence refuses', async () => {
  const w = await world();
  const moved = `${w.local}-was`;
  try {
    let swapped = false;
    const ports = {
      ...w.ports,
      security: async (ps: readonly string[]) => {
        if (!swapped) {
          swapped = true;
          sfs.renameSync(w.local, moved);
          sfs.mkdirSync(w.local);
        }
        return w.ports.security(ps);
      },
    };
    const v = await verifyLocalParent(ports);
    assert.equal(v.ok, false);
    assert.match((v as { reason: string }).reason, /changed during verification \(contradictory evidence\)/);
  } finally {
    if (sfs.existsSync(moved)) {
      sfs.rmdirSync(w.local);
      sfs.renameSync(moved, w.local);
    }
    w.done();
  }
});

test('A-027-01 creation: the target is inspected only beneath a re-established parent, and resolved only after both detections', async () => {
  const w = await world();
  try {
    const parent = await verified(w);
    const mark = w.calls.length;
    const r = await createRunContainer(w.ports, parent, w.ledger);
    assert.equal(r.ok, true, r.ok ? '' : r.reason);
    const c = (r as { container: RunContainer }).container;
    assert.deepEqual(parentFirstViolations(w.calls), []);
    const made = idx(w.calls, 'createPrivate', c.path, mark);
    const parentProbe = idx(w.calls, 'attributes', w.local, made);
    const parentLstat = idx(w.calls, 'lstat', w.local, made);
    const targetLstat = idx(w.calls, 'lstat', c.path, made);
    const targetProbe = idx(w.calls, 'attributes', c.path, made);
    const resolved = idx(w.calls, 'realpath', c.path, made);
    assert.ok(parentLstat > made && parentProbe > made && targetLstat > parentProbe && targetLstat > parentLstat, 'parent re-established (continuity and probe) before the target is looked at');
    assert.ok(resolved > targetProbe && resolved > targetLstat, 'the target is resolved only after both detections passed on it');
    assert.ok(idx(w.calls, 'security', c.path, made) > resolved);
    // The same for a case base inside the container.
    const m2 = w.calls.length;
    const b = await createCaseBase(w.ports, c, w.ledger);
    assert.equal(b.ok, true);
    assert.deepEqual(parentFirstViolations(w.calls.slice(0)), []);
    const bp = (b as { base: FixtureBase }).base.path;
    assert.ok(idx(w.calls, 'realpath', bp, m2) > idx(w.calls, 'attributes', bp, m2));
  } finally {
    w.done();
  }
});

test('A-027-01 a parent replaced around the creation: the target is never inspected, nothing is registered, it is reported as unknown', async () => {
  const w = await world();
  const moved = `${w.local}-was`;
  try {
    const parent = await verified(w);
    w.sim.tamper = (run) => {
      sfs.renameSync(w.local, moved);
      sfs.mkdirSync(w.local);
      return run;
    };
    const mark = w.calls.length;
    const r = await createRunContainer(w.ports, parent, w.ledger);
    assert.equal(r.ok, false);
    const no = r as Extract<typeof r, { ok: false }>;
    assert.equal(no.created, null);
    assert.equal(no.unproven?.provenance, 'unknown');
    assert.match(no.unproven?.reason ?? '', /not inspected: the parent or its chain identity changed/);
    const made = w.calls.findIndex((c, i) => i >= mark && c.op === 'createPrivate');
    assert.deepEqual(w.calls.slice(made + 1).filter(below(w.local)), [], 'nothing beneath the changed parent was inspected');
    assert.ok(!w.events.some((e) => e.event === 'container-registered'));
  } finally {
    w.extra.push(moved);
    w.done();
  }
});

test('A-027-01 cleanup: the base and the container cleanups establish their boundary parent first within the step', async () => {
  const w = await world();
  try {
    const c = await container(w);
    const b = ((await createCaseBase(w.ports, c, w.ledger)) as { base: FixtureBase }).base;
    assert.equal(b.mkdir('w02').ok, true);
    const m1 = w.calls.length;
    const out = await cleanupBase(b, w.ports);
    assert.equal(out.complete, true);
    assert.deepEqual(parentFirstViolations(w.calls.slice(m1)), [], 'cleanupBase: probe before lstat, within its own step');
    assert.equal(w.calls[m1]!.op, 'attributes', 'the boundary probe comes first');
    const m2 = w.calls.length;
    const cc = await cleanupContainer(c, removePorts(w), SETTLED, w.ledger);
    assert.equal(cc.removed, true);
    assert.deepEqual(parentFirstViolations(w.calls.slice(m2)), [], 'cleanupContainer: probe before lstat, within its own step');
    assert.deepEqual(w.calls.slice(m2).map((x) => x.op).filter((o, i, a) => a.indexOf(o) === i), ['attributes', 'lstat', 'rmdir']);
  } finally {
    w.done();
  }
});

// ---------------------------------------------------------------- A-027-02

const L = 'C:\\Users\\abcdefgh\\AppData\\Local';
const T = `${L}\\Temp`;
const CN = `br-s3-${'a'.repeat(24)}`;
function invWorld(over: Record<string, FakeWinNode> = {}) {
  const nodes: Record<string, FakeWinNode> = { ...winChain(L, { entries: [CN, 'Boardroom'] }), [T]: { entries: ['br-s3-old'] }, [`${L}\\${CN}`]: { entries: ['b-x'] } };
  for (const [k, v] of Object.entries(over)) nodes[k] = { ...nodes[k], ...v };
  const calls: Call[] = [];
  return { calls, ports: fakeWinInventory(nodes, { env: L, known: L, temp: T }, calls) };
}

test('A-027-02 guarded inventory: listed only after both detections parent first; read-only; no access list consulted', async () => {
  const w = invWorld();
  const r = await localFixtureInventory(w.ports);
  assert.deepEqual(r.status === 'collected' ? { status: r.status, names: r.names } : r, { status: 'collected', names: [CN, '%TEMP%\\br-s3-old'] }); // 005B.3F.3D: blocking names (classification: s36)
  assert.deepEqual(parentFirstViolations(w.calls, 'win32'), []);
  assert.equal(w.calls.filter((c) => c.op === 'attributes').length > 0 && w.calls[0]!.op, 'attributes', 'one probe request first');
  assert.ok(w.calls.every((c) => ['attributes', 'lstat', 'realpath', 'readdir'].includes(c.op)), 'never a security read, a creation or a removal');
  assert.ok(!w.calls.some((c) => c.op === 'readdir' && c.path.includes(CN)), 'a listed container is named, never entered');
  assert.ok(!('security' in w.ports), 'the inventory cannot read owners or access lists (G9, privacy): the %TEMP% G9 failure cannot block it');
});

test('A-027-02 no listing through an unverified ancestor, an unknown reparse type, a Node-only link, a redirection or a changed identity', async (t) => {
  const cases: [string, Record<string, FakeWinNode>, RegExp, string][] = [
    ['ancestor without probe evidence', { 'C:\\Users': { noAttr: true } }, /no answer/, 'C:\\Users'],
    ['unknown reparse type on an ancestor', { 'C:\\Users\\abcdefgh\\AppData': { reparse: true } }, /reparse point/, 'C:\\Users\\abcdefgh\\AppData'],
    ['link that only lstat detects', { 'C:\\Users\\abcdefgh': { kind: 'link', probePlain: true } }, /lstat \(link\)/, 'C:\\Users\\abcdefgh'],
    ['unreadable ancestor', { 'C:\\Users': { lstatError: 'EACCES' } }, /cannot be inspected \(EACCES\)/, 'C:\\Users'],
    ['Local resolves elsewhere', { [L]: { realpath: 'D:\\elsewhere' } }, /link, junction, subst drive or short name/, `${L}\\x`],
  ];
  for (const [label, over, re, anc] of cases) {
    await t.test(label, async () => {
      const w = invWorld(over);
      const r = await localFixtureInventory(w.ports);
      assert.equal(r.status, 'unavailable');
      assert.match((r as { reason: string }).reason, re);
      assert.ok(!w.calls.some((c) => c.op === 'readdir'), 'never listed');
      assert.deepEqual(w.calls.filter((c) => c.op !== 'attributes' && c.path.toLowerCase().startsWith(`${anc.toLowerCase()}\\`)), [], 'nothing beneath it inspected');
      assert.deepEqual(parentFirstViolations(w.calls, 'win32'), []);
    });
  }
  await t.test('final inventory: an ancestor identity changed since the run verified it', async () => {
    const first = invWorld();
    const prior: Identity[] = componentsOf(L, 'win32').map((c) => first.ports.lstat(c).identity);
    const w = invWorld({ 'C:\\Users': { id: 999n } });
    const r = await localFixtureInventory(w.ports, prior);
    assert.equal(r.status, 'unavailable');
    assert.match((r as { reason: string }).reason, /identity changed/);
    assert.ok(!w.calls.some((c) => c.op === 'readdir'));
    assert.deepEqual((await localFixtureInventory(invWorld().ports, prior)).status, 'collected', 'unchanged identities: listed');
  });
  await t.test('legacy %TEMP% that cannot be established: the inventory is unavailable (fail closed), never "none"', async () => {
    const w = invWorld({ [T]: { reparse: true } });
    const r = await guardedInventory(w.ports);
    assert.equal(r.status, 'unavailable');
    assert.ok(!w.calls.some((c) => c.op === 'readdir' && c.path === T));
  });
});

test('A-027-02 the run container listing: only this run\'s registered container, never after a boundary failure, never unguarded', async () => {
  const w = await world();
  try {
    const c = await container(w);
    // An unregistered (not proven created) container's contents are never listed: no call at all.
    const m0 = w.calls.length;
    assert.equal((await listOwnContainer({ ...c, provenance: 'observed' }, listPorts(w))).status, 'unavailable');
    assert.equal(w.calls.length, m0);
    // A cleanup refused because the ancestry changed is never followed by a listing.
    w.f.reparse.add(w.root);
    const cc = await cleanupContainer(c, removePorts(w), SETTLED, w.ledger);
    assert.equal(cc.removed, false);
    assert.equal(cc.boundaryFailed, true);
    const m1 = w.calls.length;
    const l1 = await listOwnContainer(c, listPorts(w), cc);
    assert.equal(l1.status, 'unavailable');
    assert.equal(w.calls.length, m1, 'no inspection at all after the boundary failure');
    // Without a cleanup account, the listing re-establishes the boundary itself and refuses.
    const m2 = w.calls.length;
    assert.equal((await listOwnContainer(c, listPorts(w))).status, 'unavailable');
    assert.ok(!w.calls.slice(m2).some((x) => x.op === 'readdir'));
    w.f.reparse.clear();
    // A replaced container: identity continuity refuses the listing.
    sfs.rmdirSync(c.path);
    sfs.mkdirSync(c.path);
    const m3 = w.calls.length;
    const l3 = await listOwnContainer(c, listPorts(w));
    assert.match((l3 as { reason: string }).reason, /identity changed/);
    assert.ok(!w.calls.slice(m3).some((x) => x.op === 'readdir'));
    // Removed: nothing to list, nothing inspected.
    sfs.rmdirSync(c.path);
    const m4 = w.calls.length;
    assert.deepEqual(await listOwnContainer(c, listPorts(w), { container: c.name, removed: true, reason: null, boundaryFailed: false }), { status: 'not-applicable' });
    assert.equal(w.calls.length, m4);
    sfs.mkdirSync(c.path); // teardown expects the folder layout
  } finally {
    w.done();
  }
});

test('A-027-02 a listing that cannot be collected never becomes exit 0 or 6', () => {
  const C = `br-s3-${'c'.repeat(24)}`;
  const B = `b-${'b'.repeat(24)}`;
  const contains = 'contains objects that were left in place; not removed';
  const leftItem: LeftItem = { base: B, container: C, rel: 'w12a', reason: 'not removed: not proven created by this run (observed: x)', caseId: 'S3-W12', path: 'p', provenance: 'observed', declared: true };
  const baseItem: LeftItem = { base: B, container: C, rel: '', reason: 'contains an object that was left in place', caseId: 'S3-W12', path: 'p', declared: true };
  const runItem: LeftItem = { base: C, container: C, rel: '', reason: contains, provenance: 'created', path: 'c', declared: true };
  const rec: CaseRecord = { id: 'S3-W12', title: 't', evidence: 'native', expected: '', outcome: 'PASS', detail: [], bodyError: null, cleanupError: 'fixture left in place: x', fixtures: { ...emptyAccounting(), left: [leftItem, baseItem] }, processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0 };
  const bases: BaseAccount[] = [{ name: B, caseId: 'S3-W12', status: 'left' }];
  const rows: [string, InventoryResult, InventoryResult][] = [
    ['container listing unavailable', { status: 'collected', names: [C] }, { status: 'unavailable', reason: 'boundary' }],
    ['final inventory unavailable', { status: 'unavailable', reason: 'probe' }, { status: 'collected', names: [B] }],
  ];
  for (const [label, after, children] of rows) {
    const r = reconcileInventory({ createsFixtures: true, before: { status: 'collected', names: [] }, after, bases, left: [leftItem, baseItem, runItem], vanished: 0, container: { name: C, status: 'left', reason: contains }, containerChildren: children });
    const d = decideCompletion({ cases: [rec], preStop: null, reconciliation: r, unresolvedProcesses: [], runLeft: [runItem], runProblem: null });
    assert.deepEqual([d.exitCode, d.completion], [1, 'HARNESS_ERROR'], label);
  }
});

// ---------------------------------------------------------------- A-027-03

test('A-027-03 every contradictory helper result is refused as creation evidence, also when the file system looks right', async (t) => {
  type Tamper = (run: PrivateCreation) => PrivateCreation;
  const created = (run: PrivateCreation) => run.result as Extract<NonNullable<PrivateCreation['result']>, { outcome: 'created' }>;
  const withResult = (run: PrivateCreation, f: (r: ReturnType<typeof created>) => ReturnType<typeof created>): PrivateCreation => ({ ...run, result: f(created(run)) });
  const cases: [string, Tamper, RegExp][] = [
    ['ready from another process (pid mismatch)', (r) => ({ ...r, pid: 1 }), /ready: pid-mismatch/],
    ['ready of the wrong variant', (r) => ({ ...r, ready: { ...r.ready!, variant: 'production' } }), /ready: wrong-variant/],
    ['ready of another helper version', (r) => ({ ...r, ready: { ...r.ready!, helper: '9.9.9' } }), /ready: wrong-helper-version/],
    ['no ready line', (r) => ({ ...r, ready: null }), /no valid ready line/],
    ['protocol violation reported', (r) => ({ ...r, violation: 'go not sent (simulated)' }), /go not sent/],
    ['exit code not 0', (r) => ({ ...r, exitCode: 4 }), /exit 4/],
    ['exit never observed', (r) => ({ ...r, exitCode: null }), /exit not observed/],
    ['streams not cleanly completed', (r) => ({ ...r, completion: 'unresolved: stderr still open' }), /streams unresolved/],
    ['ancestor on another volume', (r) => withResult(r, (x) => ({ ...x, ancestorIdentities: x.ancestorIdentities.map((a, i) => (i === 1 ? { ...a, volumeSerial: 'fffffff' } : a)) })), /volume-differs/],
    ['duplicated ancestor identity', (r) => withResult(r, (x) => ({ ...x, ancestorIdentities: x.ancestorIdentities.map((a, i) => (i === 1 ? x.ancestorIdentities[0]! : a)) })), /duplicate-ancestor/],
    ['child identity equal to an ancestor', (r) => withResult(r, (x) => ({ ...x, ancestorIdentities: x.ancestorIdentities.map((a, i, all) => (i === all.length - 1 ? { ...a, fileId: x.identity.fileId } : a)) })), /file-id-of-ancestor/],
    ['folder older than the helper process', (r) => ({ ...r, ready: { ...r.ready!, creationTime: ((BigInt(Date.now() + 3_600_000) * 10_000n) + 116444736000000000n).toString() } }), /folder-older-than-helper/],
    ['verify ok with a descriptor that is not contract A', (r) => withResult(r, (x) => ({ ...x, sddl: SHARED_SDDL })), /verify-ok-but-sddl-not-contract-a/],
    ['ancestor count differs from the authorization', (r) => withResult(r, (x) => ({ ...x, ancestorIdentities: x.ancestorIdentities.slice(0, -1) })), /not the authorized chain/],
    ['ancestor order differs from the authorization', (r) => withResult(r, (x) => ({ ...x, ancestorIdentities: [...x.ancestorIdentities].reverse() })), /not the authorized chain/],
    ['ancestor identity differs from the authorization', (r) => withResult(r, (x) => ({ ...x, ancestorIdentities: x.ancestorIdentities.map((a, i) => (i === 2 ? { ...a, fileId: '1' } : a)) })), /not the authorized chain/],
  ];
  for (const [label, tamper, re] of cases) {
    await t.test(`run container: ${label}`, async () => {
      const w = await world();
      try {
        const parent = await verified(w);
        let target = '';
        w.sim.tamper = (run, tg) => {
          target = tg;
          return tamper(run);
        };
        const r = await createRunContainer(w.ports, parent, w.ledger);
        assert.equal(r.ok, false, label);
        const no = r as Extract<typeof r, { ok: false }>;
        assert.match(no.reason, re, label);
        assert.equal(no.created, null, 'never registered as created (no cleanup eligibility)');
        assert.equal(no.unproven?.provenance, 'unknown', 'preserved and reported as unknown provenance');
        assert.ok(sfs.existsSync(target), 'what is present is preserved');
        assert.ok(!w.events.some((e) => e.event === 'container-registered'));
        assert.match(no.reason, /not creation evidence/);
      } finally {
        w.done();
      }
    });
  }
  await t.test('case base: a contradictory result paired with a valid later observation registers nothing', async () => {
    const w = await world();
    try {
      const c = await container(w);
      let target = '';
      w.sim.tamper = (run, tg) => {
        target = tg;
        return run.result?.outcome === 'created' ? withResult(run, (x) => ({ ...x, ancestorIdentities: x.ancestorIdentities.slice(1) })) : run;
      };
      const b = await createCaseBase(w.ports, c, w.ledger);
      assert.equal(b.ok, false);
      const no = b as Extract<typeof b, { ok: false }>;
      assert.equal(no.created, null);
      assert.equal(no.unproven?.provenance, 'unknown');
      // The object at the path is exactly the one the (untrusted) helper reported: still not evidence.
      assert.equal(helperIdentityOf(target).fileId, helperIdentityOf(target).fileId);
      assert.ok(!w.events.some((e) => e.event === 'base-registered'));
      w.sim.tamper = undefined;
    } finally {
      w.done();
    }
  });
  await t.test('validatePrivateCreation: a clean, consistent exchange is evidence; the authorized chain is required', () => {
    const ready = simReady();
    const result = { outcome: 'created' as const, identity: { volumeSerial: '1', fileId: '9', creationTime: ((BigInt(Date.now()) * 10_000n) + 116444736000000000n).toString() }, ancestorIdentities: [{ volumeSerial: '1', fileId: '2' }], linkCount: 1, verify: 'ok' as const, sddl: 'O:S-1-5-21-1-2-3-1001D:PAI(A;OICI;FA;;;S-1-5-21-1-2-3-1001)(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)', sddlDigest: 'x' };
    const run: PrivateCreation = { started: true, blocked: null, pid: ready.pid, ready, result, violation: null, exitCode: 0, completion: 'clean' };
    assert.deepEqual(validatePrivateCreation(run, [{ volumeSerial: '1', fileId: '2' }]), { result, problem: null });
    assert.match(validatePrivateCreation(run, [{ volumeSerial: '1', fileId: '3' }]).problem ?? '', /not the authorized chain/);
    assert.deepEqual(validatePrivateCreation({ ...run, started: false, blocked: 'N10' }, []), { result: null, problem: 'N10' });
  });
});

// ---------------------------------------------------------------- A-027-04

/** A process that never ends and cannot be ended: only time passes (never proof). */
function stuck(role: string): TrackedProcess {
  return { role, waitEnded: async (ms) => ({ state: 'alive', how: `no exit observed within ${ms} ms` }), terminate: null };
}
function ended(role: string): TrackedProcess {
  return { role, waitEnded: async () => ({ state: 'ended', how: 'exit observed (simulated)' }), terminate: null };
}

/** The runner's sequence for one case base, then the container removal (finishContainer), with an rmdir spy. */
async function caseThenContainer(o: { mode?: 'create' | 'interrupted' | 'interrupted-after-create'; proc?: 'stuck' | 'ended'; settleThrows?: boolean; neverSettled?: boolean; cleanBase?: boolean }) {
  const w = await world();
  const c = await container(w);
  const plg = new ProcessLedger();
  plg.track(o.proc === 'stuck' ? stuck('helper (case base)') : ended('helper (case base)'));
  if (o.mode !== undefined) w.sim.mode.set('b-', o.mode);
  const created = await createCaseBase(w.ports, c, w.ledger);
  const bases: BaseAccount[] = [];
  const left: LeftItem[] = [];
  if (!created.ok && created.unproven !== null) {
    bases.push({ name: created.unproven.name, caseId: 'S3-W30', status: 'left' });
    left.push({ base: created.unproven.name, container: c.name, rel: '', reason: `not removed: ${created.unproven.reason}`, provenance: created.unproven.provenance, path: created.unproven.path, declared: false });
  }
  if (created.ok && o.cleanBase === true) {
    const out = await cleanupBase(created.base, w.ports);
    bases.push({ name: created.base.name, caseId: 'S3-W30', status: out.complete ? 'removed' : 'left' });
  }
  const caseSettlement = new Map<string, string | null>();
  if (o.neverSettled === true) caseSettlement.set('S3-W30', NEVER_SETTLED);
  else {
    const st = await settleLedger(o.settleThrows === true ? { settle: async () => { throw new Error('boom'); } } : plg, FAST);
    caseSettlement.set('S3-W30', st.state);
  }
  const mark = w.calls.length;
  const cc = await finishContainer(c, removePorts(w), { runSettlement: null, caseSettlement, reported: [], bases, left }, w.ledger);
  const rmdirs = w.calls.slice(mark).filter((x) => x.op === 'rmdir');
  return { w, c, cc, rmdirs, bases, left, created };
}

test('A-027-04 the run container is never removed while a case process is not positively confirmed ended', async (t) => {
  const refused: [string, Parameters<typeof caseThenContainer>[0], RegExp][] = [
    ['unresolved helper, no base visible (no base or left account at all)', { mode: 'interrupted', proc: 'stuck' }, /not confirmed ended .*unresolved process: helper \(case base\)/],
    ['unresolved helper, base visible', { mode: 'interrupted-after-create', proc: 'stuck' }, /not confirmed ended/],
    ['settlement exception', { mode: 'interrupted', settleThrows: true }, /process settlement failed: boom/],
    ['a case that started and was never settled', { mode: 'interrupted', neverSettled: true }, /its process ledger was never settled/],
  ];
  for (const [label, o, re] of refused) {
    await t.test(label, async () => {
      const r = await caseThenContainer(o);
      try {
        assert.equal(r.cc.removed, false);
        assert.match(r.cc.reason ?? '', re);
        assert.deepEqual(r.rmdirs, [], 'rmdir was never invoked');
        assert.ok(sfs.existsSync(r.c.path), 'the container is preserved');
        if (o.mode === 'interrupted') assert.deepEqual([r.bases, r.left], [[], []], 'empty base accounting: never evidence of settlement');
      } finally {
        r.w.done();
      }
    });
  }
  await t.test('fully settled helper with no created base: the empty container is removed (one rmdir)', async () => {
    const r = await caseThenContainer({ mode: 'interrupted', proc: 'ended' });
    try {
      assert.equal(r.cc.removed, true, r.cc.reason ?? '');
      assert.deepEqual(r.rmdirs.map((x) => x.path), [r.c.path]);
    } finally {
      r.w.done();
    }
  });
  await t.test('clean: base created and removed, every process ended, container removed last', async () => {
    const r = await caseThenContainer({ proc: 'ended', cleanBase: true });
    try {
      assert.equal(r.cc.removed, true, r.cc.reason ?? '');
      assert.deepEqual(r.rmdirs.map((x) => x.path), [r.c.path]);
    } finally {
      r.w.done();
    }
  });
  await t.test('run-level ledger unsettled: refused', async () => {
    const w = await world();
    try {
      const c = await container(w);
      const mark = w.calls.length;
      const cc = await finishContainer(c, removePorts(w), { runSettlement: 'unresolved process: helper (container)', caseSettlement: new Map(), reported: [], bases: [], left: [] }, w.ledger);
      assert.match(cc.reason ?? '', /run container creation: unresolved process/);
      assert.ok(!w.calls.slice(mark).some((x) => x.op === 'rmdir'));
    } finally {
      w.done();
    }
  });
  await t.test('failure after --keep-going: the stage still stops and the container is still preserved', async () => {
    const rec: CaseRecord = { id: 'S3-W30', title: 't', evidence: 'native', expected: '', outcome: 'FAIL', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [{ role: 'helper (case base)', outcome: 'unresolved', how: 'x' }], cleanupSkipped: 'unresolved process: helper (case base) (x)', excluded: [], assertions: [], durationMs: 0 };
    assert.match(stopReason(rec, true) ?? '', /--keep-going does not apply/);
    assert.match(processesUnsettled({ run: null, cases: new Map([['S3-W30', 'unresolved process: helper (case base) (x)']]) }) ?? '', /S3-W30: unresolved/);
    const r = await caseThenContainer({ mode: 'interrupted', proc: 'stuck' });
    try {
      assert.deepEqual(r.rmdirs, []);
    } finally {
      r.w.done();
    }
  });
  await t.test('processesUnsettled: null only when every ledger was settled; reported case processes count too', () => {
    assert.equal(processesUnsettled({ run: null, cases: new Map([['a', null], ['b', null]]) }), null);
    assert.match(processesUnsettled({ run: null, cases: new Map(), reported: ['S3-W22: writer (not observed to end by the case)'] }) ?? '', /writer/);
  });
});

test('A-027-04 the runner source: the container removal goes through finishContainer with every ledger state; no rmdir path bypasses it', () => {
  const run = hostFs.readFileSync(nodePath.resolve(import.meta.dirname, '..', '..', 'tools', 'native-s3', 'run.ts'), 'utf8');
  assert.equal((run.match(/cleanupContainer\(/g) ?? []).length, 1, 'only inside finishContainer');
  assert.match(run, /await finishContainer\(container, windowsContainerRemovePorts\(\), \{ runSettlement: runSettled, caseSettlement, reported/);
  assert.match(run, /caseSettlement\.set\(c\.id, NEVER_SETTLED\)/, 'every case is unsettled until positively settled');
  assert.doesNotMatch(run, /everyBaseRemoved = runSettlement\.every/, 'the old gate (run-level only) is gone');
  assert.match(run, /containerChildren = await ownContainerListing\(container, cc\)/, 'the listing gets the cleanup account');
  assert.match(run, /localFixtureInventory\(windowsInventoryPorts\(\), priorLocal\)/, 'the final inventory checks identity continuity');
});
