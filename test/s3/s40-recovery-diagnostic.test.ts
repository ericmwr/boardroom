/**
 * s40 (Assignment 005B.3F.4D): the read-only W10 recovery diagnostic
 * (recovery decision package revision 2, design R1; RC-1 and RC-2 approved
 * by Eric; execution, RC-3, not authorized).
 *
 * Cloud-only, synthetic: every observation comes from the in-memory world
 * of support/recovery-fake-ports.ts (simulated Windows paths; a host path
 * is a namespace leak). Nothing here reads a real Local folder, a real
 * evidence folder or a Windows fixture, starts the diagnostic command or
 * starts any process.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CHECKS, type DiagnosticResult, EXIT, runDiagnostic } from '../../tools/recovery-w10/diagnostic.ts';
import { HISTORICAL, RECOVERY_COMMAND, RECOVERY_SCRIPT } from '../../tools/recovery-w10/expectations.ts';
import { type BaseListingAuthorization, baseListingIssued, evaluateGate, type GateInput } from '../../tools/recovery-w10/gate.ts';
import { renderReport, sanitizeInputFor } from '../../tools/recovery-w10/report.ts';
import { SUITES } from '../../tools/test-all/run.ts';
import { BASE, BASE_PATH, CONTAINER, gateObject, CONTAINER_PATH, callsOn, EMPTY_DACL, EVIDENCE, idText, LOCAL, makeWorld, newId, node, OBJECT_PATH, OTHER, portsOf, PRIVATE_SDDL, touchedBeneath, USER, USER_NAME, type World, type WorldOptions } from './support/recovery-fake-ports.ts';
import { readSourceText } from './support/source-text.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const FP = '0123456789abcdef';

const npmEnv = { npm_lifecycle_event: RECOVERY_SCRIPT, npm_lifecycle_script: RECOVERY_COMMAND };
const gateInput = (argv: string[], over: Partial<GateInput> = {}): GateInput => ({ platform: 'win32', argv, env: npmEnv, fingerprint: FP, ...over });

/** A base-listing capability issued by the gate (the only way to obtain one). */
function listingCap(): BaseListingAuthorization {
  const g = evaluateGate(gateInput([`--evidence=${EVIDENCE}`, `--confirm-read-only=${FP}`, `--authorize-base-listing=${FP}:${HISTORICAL.runFolder}`]));
  assert.ok(g.ok && !g.usage && g.listing !== null);
  return g.listing;
}

async function run(w: World, o: { listing?: boolean; mode?: 'standard' | 'evidence-only' } = {}): Promise<DiagnosticResult> {
  return runDiagnostic(portsOf(w), { evidenceDir: EVIDENCE, mode: o.mode ?? 'standard', listing: o.listing === false ? null : listingCap() });
}

const status = (r: DiagnosticResult) => Object.fromEntries(r.checks.map((c) => [c.id, c.status]));
const check = (r: DiagnosticResult, id: string) => r.checks.find((c) => c.id === id)!;

/** After a stop at `id`, every later check is SKIPPED and nothing beneath was touched. */
function assertStoppedAt(r: DiagnosticResult, id: string, st: 'FAIL' | 'UNAVAILABLE' | 'ERROR'): void {
  assert.equal(r.stoppedAt, id);
  const i = CHECKS.findIndex((c) => c.id === id);
  assert.equal(r.checks[i]!.status, st, `${id}: ${r.checks[i]!.reason}`);
  for (const c of r.checks.slice(i + 1)) {
    assert.equal(c.status, 'SKIPPED', c.id);
    assert.match(c.reason ?? '', new RegExp(`stopped at ${id}`));
  }
  assert.equal(r.checks.length, CHECKS.length);
  assert.equal(r.exitCode, st === 'FAIL' ? EXIT.FAILED : st === 'UNAVAILABLE' ? EXIT.UNAVAILABLE : EXIT.ERROR);
}

/** w10e is never listed, never opened by realpath, and nothing beneath it is ever inspected. */
function assertW10eNeverListed(w: World): void {
  assert.equal(callsOn(w, 'readdir', OBJECT_PATH), 0, 'w10e was listed');
  assert.equal(callsOn(w, 'realpath', OBJECT_PATH), 0, 'w10e was resolved (opened)');
  assert.deepEqual(touchedBeneath(w, OBJECT_PATH).filter((c) => c.path.toLowerCase() !== OBJECT_PATH.toLowerCase()), [], 'something beneath w10e was inspected');
}

/** Only read-only port operations were ever looked up; nothing outside the simulated world was reached. */
function assertReadOnly(w: World): void {
  const allowed = new Set(['platform', 'env', 'knownLocal', 'lstat', 'realpath', 'attributes', 'security', 'token', 'readdir', 'readFile']);
  for (const p of w.accessed) assert.ok(allowed.has(p), `port property ${p} looked up`);
  assert.equal(w.calls.filter((c) => c.op === 'readFile' && !c.path.toLowerCase().startsWith(EVIDENCE.toLowerCase())).length, 0, 'a file outside the evidence folder was read');
  assert.equal(callsOn(w, 'readFile', path.win32.join(EVIDENCE, 'local-detail.json')), 0, 'local-detail.json was read');
  // No host fallback: every file-system call named a simulated Windows path of the world (a host path is ESIMLEAK).
  for (const c of w.calls.filter((x) => !['env', 'knownLocal', 'token'].includes(x.op))) assert.match(c.path, /^[A-Za-z]:\\/, `${c.op} reached ${c.path}`);
}

// ---------------------------------------------------------------- expected evidence

test('s40 expected evidence with the RC-3 base listing: every check passes, root to leaf, w10e never listed', async () => {
  const w = makeWorld();
  const r = await run(w);
  assert.deepEqual(Object.values(status(r)), new Array(CHECKS.length).fill('PASS'), JSON.stringify(r.checks.filter((c) => c.status !== 'PASS')));
  assert.equal(r.completion, 'COMPLETE');
  assert.equal(r.exitCode, EXIT.COMPLETE);
  assert.deepEqual(r.listed, ['local', 'container', 'base']);
  assertW10eNeverListed(w);
  assertReadOnly(w);
  // Each listing comes after its folder was established: the last lstat of the folder precedes its readdir.
  for (const p of [LOCAL, CONTAINER_PATH, BASE_PATH]) {
    const ls = w.calls.findIndex((c) => c.op === 'readdir' && c.path.toLowerCase() === p.toLowerCase());
    const before = w.calls.slice(0, ls).filter((c) => c.op === 'lstat' && c.path.toLowerCase() === p.toLowerCase()).length;
    assert.ok(ls > 0 && before > 0, `${p} listed before it was established`);
    const attrs = w.calls.slice(0, ls).filter((c) => c.op === 'attributes' && c.path.toLowerCase() === p.toLowerCase()).length;
    assert.ok(attrs > 0, `${p} listed before the second detection`);
  }
  // Historical and present evidence are labelled apart; continuity is never called provenance.
  assert.equal(check(r, 'R1-1').evidence, 'historical');
  for (const id of ['R1-2', 'R1-3', 'R1-4', 'R1-5', 'R1-6', 'R1-7', 'R1-8', 'R1-9']) assert.equal(check(r, id).evidence, 'present');
  assert.ok(check(r, 'R1-8').facts.some((f) => /continuity since registration/.test(f)));
  assert.ok(check(r, 'R1-8').facts.some((f) => /provenance: NOT established/.test(f)));
  assert.ok(check(r, 'R1-9').facts.some((f) => /directory emptiness: NOT established/.test(f)));
  assert.ok(check(r, 'R1-1').facts.some((f) => /not recorded and not required \(F-3F4C-9\)/.test(f)));
  assert.ok(!check(r, 'R1-1').facts.some((f) => /process ID [0-9]|creation time [0-9]/.test(f)));
});

test('s40 without the base listing authorization: R1-7 to R1-9 are skipped, the base is never listed, w10e never touched', async () => {
  const w = makeWorld();
  const r = await run(w, { listing: false });
  assert.deepEqual(status(r), { E0: 'PASS', 'R1-1': 'PASS', 'R1-2': 'PASS', 'R1-3': 'PASS', 'R1-4': 'PASS', 'R1-5': 'PASS', 'R1-6': 'PASS', 'R1-7': 'SKIPPED', 'R1-8': 'SKIPPED', 'R1-9': 'SKIPPED' });
  assert.match(check(r, 'R1-7').reason!, /not authorized/);
  assert.match(check(r, 'R1-8').reason!, /depends on R1-7/);
  assert.equal(r.completion, 'PARTIAL_NOT_AUTHORIZED');
  assert.equal(r.exitCode, EXIT.PARTIAL_NOT_AUTHORIZED);
  assert.deepEqual(r.listed, ['local', 'container']);
  assert.equal(callsOn(w, 'readdir', BASE_PATH), 0);
  assert.deepEqual(touchedBeneath(w, OBJECT_PATH), [], 'w10e was touched without the listing');
});

test('s40 a capability not issued by the gate (a hand-made object) never unlocks the base listing', async () => {
  const w = makeWorld();
  const fake = Object.freeze({ kind: 'w10-base-listing', fingerprint: FP, run: HISTORICAL.runFolder }) as BaseListingAuthorization;
  assert.equal(baseListingIssued(fake), false);
  const r = await runDiagnostic(portsOf(w), { evidenceDir: EVIDENCE, mode: 'standard', listing: fake });
  assert.equal(check(r, 'R1-7').status, 'SKIPPED');
  assert.equal(callsOn(w, 'readdir', BASE_PATH), 0);
});

test('s40 --evidence-only reads the historical evidence and nothing of Local', async () => {
  const w = makeWorld();
  const r = await run(w, { mode: 'evidence-only', listing: false });
  assert.deepEqual(r.checks.slice(0, 2).map((c) => c.status), ['PASS', 'PASS']);
  for (const c of r.checks.slice(2)) assert.equal(c.status, 'SKIPPED');
  assert.equal(r.exitCode, EXIT.PARTIAL_NOT_AUTHORIZED);
  assert.deepEqual(touchedBeneath(w, LOCAL), []);
  // A-038-01: the Local path is established from its two sources (no file-system access) to decide separation; nothing on the Local drive is touched and nothing is listed.
  assert.equal(w.calls.filter((c) => c.op === 'knownLocal').length, 1);
  assert.deepEqual(touchedBeneath(w, 'C:\\'), []);
  assert.equal(w.calls.filter((c) => c.op === 'readdir' || c.op === 'security').length, 0);
});

// ---------------------------------------------------------------- historical evidence (R1-1)

async function histFail(o: WorldOptions, expect: RegExp, st: 'FAIL' | 'UNAVAILABLE' = 'FAIL', tweak?: (w: World) => void): Promise<void> {
  const w = makeWorld(o);
  tweak?.(w);
  const r = await run(w);
  assertStoppedAt(r, 'R1-1', st);
  assert.match(check(r, 'R1-1').reason!, expect);
  assert.deepEqual(touchedBeneath(w, LOCAL), [], 'a present observation was made after unexpected historical evidence');
}

test('s40 R1-1 missing or inconsistent historical evidence stops before any present observation', async () => {
  await histFail({}, /ledger\.jsonl: missing/, 'FAIL', (w) => w.nodes.delete(path.win32.join(EVIDENCE, 'ledger.jsonl').toLowerCase()));
  await histFail({}, /report\.json: missing/, 'FAIL', (w) => w.nodes.delete(path.win32.join(EVIDENCE, 'report.json').toLowerCase()));
  await histFail({ ledger: { tornLine: true } }, /torn or edited ledger/);
  await histFail({ ledger: { omitRunComplete: true } }, /did not complete its accounting/);
  await histFail({ ledger: { objectProvenance: 'created' } }, /provenance observed/);
  await histFail({ ledger: { intent: 'after' } }, /follows its registration/);
  await histFail({ ledger: { objectIdentity: '1:2:-' } }, /not complete/);
  await histFail({ report: (r) => ((r.cases as { id: string; detail: string[] }[]).find((c) => c.id === 'S3-W10')!.detail = ['empty-dacl: helper created (verify ok, linkCount 1); exit 0; streams clean']) }, /helper outcome/);
  await histFail({ report: (r) => (r.unresolvedProcesses = ['S3-W10: helper (direct run)']) }, /unresolved process/);
  await histFail({ report: (r) => ((r.fixtures as { removed: number }).removed = 20) }, /fixture accounting differs/);
  await histFail({ report: (r) => ((r.fixtures as { left: { declared: boolean }[] }).left[0]!.declared = true) }, /left item/);
  await histFail({ report: (r) => ((r.sanitization as { status: string }).status = 'FAIL') }, /sanitization/);
  await histFail({ report: (r) => ((r.fixtures as { container: { status: string } }).container.status = 'removed') }, /run container is not recorded as retained/);
  await histFail({}, /changed while it was read/, 'FAIL', (w) => {
    const n = node(w, path.win32.join(EVIDENCE, 'report.json'));
    n.replacedAfter = { lstats: 2, identity: newId() };
  });
  await histFail({}, /cannot be inspected \(EACCES\)/, 'UNAVAILABLE', (w) => (node(w, path.win32.join(EVIDENCE, 'gate.json')).lstatError = 'EACCES'));
  await histFail({}, /larger than expected/, 'FAIL', (w) => (node(w, path.win32.join(EVIDENCE, 'gate.json')).text = 'x'.repeat(5000)));
  await histFail({}, /not a plain file \(link\)/, 'FAIL', (w) => (node(w, path.win32.join(EVIDENCE, 'ledger.jsonl')).kind = 'link'));
  await histFail({}, /two of the recorded identities name the same object/, 'FAIL', (w) => {
    const t = node(w, path.win32.join(EVIDENCE, 'ledger.jsonl'));
    t.text = t.text!.replace(idText(w.ids.base), idText(w.ids.container));
  });
});

test('s40 R1-1 wrong historical run or wrong folder is refused (fail closed)', async () => {
  await histFail({ gate: (g) => (g.fingerprint = 'eb87528b14a1811f') }, /gate\.json: not the historical stage D run/);
  await histFail({ gate: (g) => (g.stage = 'C') }, /gate\.json: not the historical stage D run/);
  await histFail({ report: (r) => ((r.source as { sourceFingerprint: string }).sourceFingerprint = '05a3474058616d5a') }, /wrong run/);
  await histFail({ report: (r) => ((r.source as { gitRevision: string }).gitRevision = '39345a3aaaaa') }, /revision is not the historical/);
  await histFail({ report: (r) => (r.startedAt = '2026-12-21T01:18:55.000Z') }, /does not match the evidence folder/);
  await histFail({ report: (r) => (r.exitCode = 1) }, /exit code differs/);
  await histFail({ report: (r) => (r.stage = 'E') }, /not a stage D report/);
  // A workspace without .git: the report records no revision; the fingerprint still identifies the run.
  const w = makeWorld({ report: (r) => ((r.source as { gitRevision: null }).gitRevision = null) });
  const r = await run(w);
  assert.equal(r.exitCode, EXIT.COMPLETE);
  assert.ok(check(r, 'R1-1').facts.some((f) => /no revision recorded/.test(f)));
  // Wrong folder: another run's folder name, or the folder reached through a link.
  const w2 = makeWorld();
  const r2 = await runDiagnostic(portsOf(w2), { evidenceDir: EVIDENCE.replace(HISTORICAL.runFolder, 'D-20261221T011855Z'), mode: 'standard', listing: listingCap() });
  assertStoppedAt(r2, 'R1-1', 'FAIL');
  assert.match(check(r2, 'R1-1').reason!, /wrong folder/);
  assert.equal(w2.calls.filter((c) => c.op === 'readFile').length, 0);
  await histFail({}, /reached through a link/, 'FAIL', (wx) => wx.realpathAlias.add(EVIDENCE.toLowerCase()));
  const w3 = makeWorld();
  const r3 = await runDiagnostic(portsOf(w3), { evidenceDir: path.win32.join(CONTAINER_PATH, HISTORICAL.runFolder), mode: 'standard', listing: listingCap() });
  assert.match(check(r3, 'R1-1').reason!, /fixture container/);
  assert.deepEqual(touchedBeneath(w3, CONTAINER_PATH), []);
});

test('s40 R1-1 an absent object intent is reported as an evidence gap, not a stop (exit 5)', async () => {
  const w = makeWorld({ ledger: { intent: 'absent' } });
  const r = await run(w);
  assert.equal(r.completion, 'COMPLETE_WITH_EVIDENCE_GAP');
  assert.equal(r.exitCode, EXIT.COMPLETE_WITH_EVIDENCE_GAP);
  assert.ok(check(r, 'R1-1').facts.some((f) => /intent is ABSENT/.test(f)));
});

// ---------------------------------------------------------------- Review 038 (005B.3F.4D.1)

/** A-038-01: a refusal decided by text, before any file-system access to the evidence path or to anything else. */
async function refusedBeforeAccess(w: World, evidenceDir: string, expect: RegExp, st: 'FAIL' | 'UNAVAILABLE' = 'FAIL'): Promise<void> {
  const r = await runDiagnostic(portsOf(w), { evidenceDir, mode: 'evidence-only', listing: null });
  assertStoppedAt(r, 'R1-1', st);
  assert.match(check(r, 'R1-1').reason!, expect);
  const fsOps = new Set(['lstat', 'realpath', 'attributes', 'security', 'readdir', 'readFile']);
  assert.deepEqual(w.calls.filter((c) => fsOps.has(c.op)), [], 'a file-system observation was made before the separation was decided');
}

test('s40 A-038-01 missing or invalid fixture-separation inputs stop before any evidence access', async () => {
  const w1 = makeWorld();
  delete w1.env.LOCALAPPDATA;
  await refusedBeforeAccess(w1, EVIDENCE, /fixture separation cannot be established: LOCALAPPDATA is not set/, 'UNAVAILABLE');
  const w2 = makeWorld();
  w2.known = null;
  await refusedBeforeAccess(w2, EVIDENCE, /fixture separation cannot be established: the known-folder source/, 'UNAVAILABLE');
  const w3 = makeWorld();
  w3.env.LOCALAPPDATA = 'AppData\\Local';
  await refusedBeforeAccess(w3, EVIDENCE, /LOCALAPPDATA is not a plain absolute folder path/);
  const w4 = makeWorld();
  w4.env.LOCALAPPDATA = 'C:\\Users\\other\\AppData\\Local';
  await refusedBeforeAccess(w4, EVIDENCE, /disagree/);
  const w5 = makeWorld();
  w5.env.TEMP = 'Temp';
  await refusedBeforeAccess(w5, EVIDENCE, /TEMP is not a plain absolute path/);
  const w6 = makeWorld();
  w6.env.TMP = 'C:\\';
  await refusedBeforeAccess(w6, EVIDENCE, /TMP is not a plain absolute path/);
});

test('s40 A-038-01 the evidence path never enters a fixture location (text first, then every ancestor)', async () => {
  const D = HISTORICAL.runFolder;
  // Fixture containers anywhere (any case), short-name components, %TEMP% and paths that contain Local are refused before any access.
  await refusedBeforeAccess(makeWorld(), path.win32.join(CONTAINER_PATH, D), /fixture container/);
  await refusedBeforeAccess(makeWorld(), path.win32.join(BASE_PATH, 'x', D), /fixture container/);
  await refusedBeforeAccess(makeWorld(), `D:\\BR-S3-ZzZzZzZzZzZzZzZzZzZzZzZz\\${D}`, /fixture container/);
  await refusedBeforeAccess(makeWorld(), `C:\\Users\\${USER_NAME.toUpperCase()}\\APPDATA\\LOCAL\\Br-S3-x\\${D}`, /fixture container/);
  await refusedBeforeAccess(makeWorld(), `C:\\Users\\${USER_NAME}\\AppData\\Local\\BR-S3~1\\${D}`, /fixture container|short \(8\.3\) name/);
  await refusedBeforeAccess(makeWorld(), `D:\\work\\BOARDR~1\\diagnostics-output\\native-s3\\${D}`, /short \(8\.3\) name/);
  await refusedBeforeAccess(makeWorld(), path.win32.join(LOCAL, 'Temp', 'reports', D), /inside %TEMP%/);
  const w = makeWorld();
  w.env.LOCALAPPDATA = path.win32.join(EVIDENCE, 'Local');
  w.known = w.env.LOCALAPPDATA;
  await refusedBeforeAccess(w, EVIDENCE, /contains, the Local folder/);
  // A report folder outside every fixture location passes the text checks and is then verified root to leaf.
  const ok = makeWorld();
  const r = await run(ok, { mode: 'evidence-only' });
  assert.equal(check(r, 'R1-1').status, 'PASS');
  assert.ok(check(r, 'R1-1').facts.some((f) => /separated from Local \(two sources\) and from every fixture container/.test(f)));
});

test('s40 A-038-01 historical ancestor confinement: both detections root to leaf, nothing beneath a failed ancestor, unchanged after the reads', async () => {
  const anc = 'D:\\work';
  const reads = (w: World) => w.calls.filter((c) => c.op === 'readFile').length;
  // A reparse point on an ancestor (second detection): nothing beneath it is inspected, nothing is read.
  const w1 = makeWorld();
  node(w1, anc).attr = { directory: true, reparsePoint: true };
  const r1 = await run(w1, { mode: 'evidence-only' });
  assertStoppedAt(r1, 'R1-1', 'FAIL');
  assert.match(check(r1, 'R1-1').reason!, /evidence ancestor 1.*reparse point/);
  assert.equal(touchedBeneath(w1, `${anc}\\boardroom-${USER_NAME}`).filter((c) => c.op !== 'attributes').length, 0);
  assert.equal(reads(w1), 0);
  // An ancestor that lstat reports as a link (first detection).
  const w2 = makeWorld();
  node(w2, anc).kind = 'link';
  const r2 = await run(w2, { mode: 'evidence-only' });
  assertStoppedAt(r2, 'R1-1', 'FAIL');
  assert.match(check(r2, 'R1-1').reason!, /not a plain directory by lstat/);
  assert.equal(reads(w2), 0);
  // A missing probe answer for an ancestor is UNAVAILABLE, never a pass.
  const w3 = makeWorld();
  w3.probeMissing.add(anc.toLowerCase());
  const r3 = await run(w3, { mode: 'evidence-only' });
  assertStoppedAt(r3, 'R1-1', 'UNAVAILABLE');
  assert.equal(reads(w3), 0);
  // A probe that throws: its message (which may name a path) is withheld.
  const w4 = makeWorld();
  w4.probeThrows = `cannot read D:\\work\\boardroom-${USER_NAME}`;
  const r4 = await run(w4, { mode: 'evidence-only' });
  assertStoppedAt(r4, 'R1-1', 'UNAVAILABLE');
  assert.doesNotMatch(check(r4, 'R1-1').reason!, new RegExp(USER_NAME));
  // The evidence folder replaced while the files were read: the re-check after the reads refuses.
  const w5 = makeWorld();
  node(w5, EVIDENCE).replacedAfter = { lstats: 2, identity: newId() };
  const r5 = await run(w5, { mode: 'evidence-only' });
  assertStoppedAt(r5, 'R1-1', 'FAIL');
  assert.match(check(r5, 'R1-1').reason!, /identity changed/);
  // Valid: every ancestor established once before the reads and once after; the folder itself is resolved.
  const w6 = makeWorld();
  const r6 = await run(w6, { mode: 'evidence-only' });
  assert.equal(check(r6, 'R1-1').status, 'PASS');
  assert.equal(callsOn(w6, 'lstat', 'D:\\'), 2);
  assert.equal(callsOn(w6, 'realpath', EVIDENCE), 1);
  assert.ok(check(r6, 'R1-1').facts.some((f) => /same chain of objects after the reads/.test(f)));
});

test('s40 A-038-02 run-start consistency: gate.at and report.startedAt valid, equal and naming the folder', async () => {
  const STARTED = gateObject().at as string;
  await histFail({ gate: (g) => delete g.at }, /gate\.json: the run start is missing or malformed/);
  await histFail({ gate: (g) => (g.at = 1766285918412) }, /gate\.json: the run start is missing or malformed/);
  await histFail({ gate: (g) => (g.at = '2026-12-21 02:58:38') }, /gate\.json: the run start is missing or malformed/);
  await histFail({ gate: (g) => (g.at = '2026-12-21T02:58:38Z') }, /gate\.json: the run start is missing or malformed/);
  await histFail({ gate: (g) => (g.at = '2026-02-30T02:58:38.412Z') }, /gate\.json: the run start is missing or malformed/);
  await histFail({ gate: (g) => (g.at = '2026-12-21T01:18:55.000Z') }, /gate\.json: the run start does not match the evidence folder/);
  await histFail({ report: (r) => delete r.startedAt }, /report\.json: the run start is missing or malformed/);
  await histFail({ report: (r) => (r.startedAt = 'yesterday') }, /report\.json: the run start is missing or malformed/);
  // Same second (same folder name), different value: contradictory, never accepted.
  await histFail({ report: (r) => (r.startedAt = STARTED.replace(/\.\d{3}Z$/, '.999Z')) }, /differs from gate\.json/);
  await histFail({ gate: (g) => (g.at = STARTED.replace(/\.\d{3}Z$/, '.000Z')) }, /differs from gate\.json/);
  // Valid: equal values; no helper process ID or timing is required (F-3F4C-9).
  const r = await run(makeWorld());
  assert.equal(r.exitCode, EXIT.COMPLETE);
  assert.ok(check(r, 'R1-1').facts.some((f) => /run start equals the gate record/.test(f)));
  assert.ok(check(r, 'R1-1').facts.some((f) => /not recorded and not required \(F-3F4C-9\)/.test(f)));
});

test('s40 A-038-02 settlement outcomes have the producer schema; empty settlement lists stay legitimate', async () => {
  type C = { id: string; settlement: unknown };
  const first = (r: Record<string, unknown>) => (r.cases as C[])[0]!;
  await histFail({ report: (r) => (first(r).settlement = [{ role: 'helper (direct run)', outcome: 'killed', how: 'observed exit' }]) }, /process settlement is malformed/);
  await histFail({ report: (r) => (first(r).settlement = [{ role: 'helper (direct run)', how: 'observed exit' }]) }, /process settlement is malformed/);
  await histFail({ report: (r) => (first(r).settlement = [{ role: '', outcome: 'ended', how: 'observed exit' }]) }, /process settlement is malformed/);
  await histFail({ report: (r) => (first(r).settlement = [{ role: 'helper', outcome: 'ended' }]) }, /process settlement is malformed/);
  await histFail({ report: (r) => (first(r).settlement = ['ended']) }, /process settlement is malformed/);
  await histFail({ report: (r) => (first(r).settlement = null) }, /no settlement list/);
  await histFail({ report: (r) => delete first(r).settlement }, /no settlement list/);
  await histFail({ report: (r) => (first(r).settlement = [{ role: 'helper', outcome: 'unresolved', how: 'still alive at the bound' }]) }, /unresolved process/);
  // terminated is a settled outcome of the producer; every case with an empty list is legitimate.
  const w = makeWorld({ report: (r) => (first(r).settlement = [{ role: 'helper (direct run)', outcome: 'terminated', how: 'terminated by its own handle' }]) });
  assert.equal((await run(w)).exitCode, EXIT.COMPLETE);
  const all = makeWorld({ report: (r) => (r.cases as C[]).forEach((c) => (c.settlement = [])) });
  assert.equal((await run(all)).exitCode, EXIT.COMPLETE);
});

test('s40 A-038-03 an evidence gap coexists with evidence-only exit 4 and is stated in R1-1', async () => {
  const w = makeWorld({ ledger: { intent: 'absent' } });
  const r = await run(w, { mode: 'evidence-only' });
  assert.equal(r.exitCode, EXIT.PARTIAL_NOT_AUTHORIZED);
  assert.equal(check(r, 'R1-1').status, 'PASS');
  assert.ok(check(r, 'R1-1').facts.some((f) => /intent is ABSENT/.test(f)));
  assert.deepEqual(touchedBeneath(w, 'C:\\'), []);
  const out = renderReport(r, { fingerprint: 'fc9d52154231e3ce', revision: null, mode: 'evidence-only', listingAuthorized: false }, sanitizeInputFor({}, 'D:\\ws', EVIDENCE, r.secrets));
  assert.match(out.text, /intent is ABSENT/);
  assert.match(out.text, /Completion: PARTIAL_NOT_AUTHORIZED \(exit 4\)/);
});

// ---------------------------------------------------------------- environment and Local (E0, R1-2)

test('s40 E0 elevated or unreadable token stops before any evidence is read', async () => {
  const w = makeWorld();
  w.token = { ...w.token!, elevated: true };
  const r = await run(w);
  assertStoppedAt(r, 'E0', 'FAIL');
  assert.equal(w.calls.filter((c) => c.op !== 'token').length, 0);
  const w2 = makeWorld();
  w2.token = null;
  assertStoppedAt(await run(w2), 'E0', 'UNAVAILABLE');
  // An elevated token reported later by the probe also stops.
  const w3 = makeWorld();
  w3.securityToken = { ...w3.token!, elevated: true };
  const r3 = await run(w3);
  assertStoppedAt(r3, 'R1-2', 'FAIL');
  assert.match(check(r3, 'R1-2').reason!, /elevated/);
});

test('s40 R1-2 Local sources, reparse detections, G9 and owner set', async () => {
  // Since 005B.3F.4D.1 (A-038-01) R1-1 already needs both sources of Local for the fixture separation, so a disagreement stops there; R1-2 re-reads both.
  const w1 = makeWorld();
  w1.known = 'C:\\Users\\someoneelse\\AppData\\Local';
  assertStoppedAt(await run(w1), 'R1-1', 'FAIL');
  const w2 = makeWorld();
  w2.known = null;
  assertStoppedAt(await run(w2), 'R1-1', 'UNAVAILABLE');
  const w1b = makeWorld();
  const p1b = portsOf(w1b);
  let n = 0;
  const flaky = new Proxy(p1b, { get: (t, k, r) => (k === 'knownLocal' ? async () => (n++ === 0 ? LOCAL : 'C:\\Users\\someoneelse\\AppData\\Local') : Reflect.get(t, k, r)) });
  assertStoppedAt(await runDiagnostic(flaky, { evidenceDir: EVIDENCE, mode: 'standard', listing: listingCap() }), 'R1-2', 'FAIL');
  const w3 = makeWorld();
  node(w3, `C:\\Users\\${USER_NAME}\\AppData`).attr = { directory: true, reparsePoint: true };
  const r3 = await run(w3);
  assertStoppedAt(r3, 'R1-2', 'FAIL');
  assert.match(check(r3, 'R1-2').reason!, /reparse point/);
  assert.equal(callsOn(w3, 'lstat', LOCAL), 0, 'nothing beneath a reparse point was inspected');
  const w4 = makeWorld();
  node(w4, 'C:\\Users').sddl = `O:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;BU)`;
  const r4 = await run(w4);
  assertStoppedAt(r4, 'R1-2', 'FAIL');
  assert.match(check(r4, 'R1-2').reason!, /G9 FAIL/);
  const w5 = makeWorld();
  node(w5, 'C:\\Users').sddl = `O:${OTHER}D:PAI(A;OICI;FA;;;SY)`;
  assert.match(check(await run(w5), 'R1-2').reason!, /owner class/);
  const w6 = makeWorld();
  w6.realpathAlias.add(LOCAL.toLowerCase());
  assert.match(check(await run(w6), 'R1-2').reason!, /reached through a link/);
  const w7 = makeWorld();
  w7.probeMissing.add('c:\\users');
  assertStoppedAt(await run(w7), 'R1-2', 'UNAVAILABLE');
  const w8 = makeWorld();
  node(w8, `C:\\Users\\${USER_NAME}`).lstatError = 'EACCES';
  assertStoppedAt(await run(w8), 'R1-2', 'UNAVAILABLE');
});

// ---------------------------------------------------------------- inventory and listings (R1-3, R1-5, R1-7)

test('s40 R1-3 unexpected Local inventory entries stop; they are counted, never followed, inspected or adopted', async () => {
  const extra = 'br-s3-ZZZZZZZZZZZZZZZZZZZZZZZZ';
  const w = makeWorld();
  node(w, LOCAL).children!.push(extra);
  const r = await run(w);
  assertStoppedAt(r, 'R1-3', 'FAIL');
  assert.match(check(r, 'R1-3').reason!, /entries in Local.*: 2 \(expected exactly 1\).*unexpected entries: 1/);
  assert.deepEqual(touchedBeneath(w, path.win32.join(LOCAL, extra)), []);
  assert.deepEqual(touchedBeneath(w, CONTAINER_PATH), [], 'the container is not inspected after an unexpected inventory');
  // A case variant of the prefix is a candidate too (it can only block more).
  const w2 = makeWorld();
  node(w2, LOCAL).children!.push('BR-S3-legacy');
  assertStoppedAt(await run(w2), 'R1-3', 'FAIL');
  // The container is missing.
  const w3 = makeWorld();
  node(w3, LOCAL).children = ['Microsoft'];
  assert.match(check(await run(w3), 'R1-3').reason!, /retained container \(ledger name, exact case\): ABSENT/);
  // A case variant of the container's own name is not the container.
  const w4 = makeWorld();
  node(w4, LOCAL).children = [CONTAINER.toUpperCase()];
  assertStoppedAt(await run(w4), 'R1-3', 'FAIL');
  // The listing itself fails: unavailable, never an empty inventory.
  const w5 = makeWorld();
  node(w5, LOCAL).readdirError = 'EACCES';
  assertStoppedAt(await run(w5), 'R1-3', 'UNAVAILABLE');
});

test('s40 R1-5 and R1-7 unexpected entries in the container or the base stop; R1-7 never descends', async () => {
  const w = makeWorld();
  node(w, CONTAINER_PATH).children!.push('b-unexpected');
  const r = await run(w);
  assertStoppedAt(r, 'R1-5', 'FAIL');
  assert.deepEqual(touchedBeneath(w, path.win32.join(CONTAINER_PATH, 'b-unexpected')), []);
  assert.deepEqual(touchedBeneath(w, BASE_PATH), []);
  const w2 = makeWorld();
  node(w2, CONTAINER_PATH).children = [];
  assertStoppedAt(await run(w2), 'R1-5', 'FAIL');
  const w3 = makeWorld();
  node(w3, BASE_PATH).children!.push('w10f');
  const r3 = await run(w3);
  assertStoppedAt(r3, 'R1-7', 'FAIL');
  assert.match(check(r3, 'R1-7').reason!, /entries in the W10 base: 2/);
  assert.deepEqual(touchedBeneath(w3, OBJECT_PATH), []);
  assert.deepEqual(touchedBeneath(w3, path.win32.join(BASE_PATH, 'w10f')), []);
  const w4 = makeWorld();
  node(w4, BASE_PATH).children = [];
  assertStoppedAt(await run(w4), 'R1-7', 'FAIL');
});

// ---------------------------------------------------------------- identities (R1-4, R1-6, R1-8)

test('s40 identity mismatch at each level stops that check and everything beneath it', async () => {
  for (const [p, id, what] of [[CONTAINER_PATH, 'R1-4', 'the run container'], [BASE_PATH, 'R1-6', 'the W10 base'], [OBJECT_PATH, 'R1-8', 'w10e']] as const) {
    const w = makeWorld();
    node(w, p).identity = newId(); // the object at the path is not the one the ledger names
    const r = await run(w);
    assertStoppedAt(r, id, 'FAIL');
    assert.match(check(r, id).reason!, /identity DIFFERENT/, what);
    assert.equal(callsOn(w, 'readdir', p), 0, `${what} was listed after an identity mismatch`);
    assertW10eNeverListed(w);
  }
  // A Local component replaced between R1-2 and the later checks (continuity).
  const w = makeWorld();
  node(w, `C:\\Users\\${USER_NAME}`).replacedAfter = { lstats: 3, identity: newId() };
  const r = await run(w);
  assert.equal(r.exitCode, EXIT.FAILED);
  assert.match(r.checks.find((c) => c.status === 'FAIL')!.reason!, /identity changed|changed during/);
  // A container replaced during its own check (after its first observation).
  const w2 = makeWorld();
  node(w2, CONTAINER_PATH).replacedAfter = { lstats: 2, identity: newId() };
  assert.equal((await run(w2)).exitCode, EXIT.FAILED);
});

// ---------------------------------------------------------------- reparse detections

test('s40 a reparse point at the container, the base or w10e stops before anything beneath it', async () => {
  for (const [p, id] of [[CONTAINER_PATH, 'R1-4'], [BASE_PATH, 'R1-6'], [OBJECT_PATH, 'R1-8']] as const) {
    const w = makeWorld();
    node(w, p).attr = { directory: true, reparsePoint: true };
    const r = await run(w);
    assertStoppedAt(r, id, 'FAIL');
    assert.match(check(r, id).reason!, /reparse point/);
    assert.equal(callsOn(w, 'readdir', p), 0);
    assert.equal(callsOn(w, 'realpath', p), 0, 'a reparse point is never resolved');
  }
  // First detection (lstat) reports a link while the probe saw a directory.
  const w = makeWorld();
  node(w, BASE_PATH).kind = 'link';
  assert.match(check(await run(w), 'R1-6').reason!, /not a plain directory by lstat \(link\)/);
  // The container resolves elsewhere (junction or alias above it).
  const w2 = makeWorld();
  w2.realpathAlias.add(CONTAINER_PATH.toLowerCase());
  assertStoppedAt(await run(w2), 'R1-4', 'FAIL');
});

// ---------------------------------------------------------------- descriptors (R1-4, R1-6, R1-9)

test('s40 descriptor mismatches stop (container, base, w10e)', async () => {
  const shared = `O:${USER}D:PAI(A;OICI;FA;;;${USER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)`;
  const cases: [string, string, string, RegExp][] = [
    [CONTAINER_PATH, shared, 'R1-4', /not the private descriptor/],
    [BASE_PATH, `O:${OTHER}D:PAI(A;OICI;FA;;;${OTHER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`, 'R1-6', /owner is not the current user/],
    [OBJECT_PATH, `O:${USER}D:PAI(A;;FA;;;${USER})`, 'R1-9', /1 entry/],
    [OBJECT_PATH, `O:${USER}D:NO_ACCESS_CONTROL`, 'R1-9', /NULL DACL/],
    [OBJECT_PATH, `O:${USER}D:AI`, 'R1-9', /not protected/],
    [OBJECT_PATH, `O:${OTHER}D:PAI`, 'R1-9', /owner is not the current user/],
    [OBJECT_PATH, `O:${USER}D:PAR`, 'R1-9', /auto-inherit required/],
    [OBJECT_PATH, `O:${USER}`, 'R1-9', /no DACL/],
    [OBJECT_PATH, 'O:garbage', 'R1-9', /strict parser/],
  ];
  for (const [p, sddl, id, re] of cases) {
    const w = makeWorld();
    node(w, p).sddl = sddl;
    const r = await run(w);
    assertStoppedAt(r, id, 'FAIL');
    assert.match(check(r, id).reason!, re, sddl);
    assertW10eNeverListed(w);
  }
  // The auto-inherited flag is reported, not a stop.
  const w = makeWorld();
  node(w, OBJECT_PATH).sddl = `O:${USER}D:P`;
  const r = await run(w);
  assert.equal(r.exitCode, EXIT.COMPLETE);
  assert.ok(check(r, 'R1-9').facts.some((f) => /auto-inherited flag: NOT set/.test(f)));
  // The descriptor could not be read: unavailable, never inferred.
  const w2 = makeWorld();
  node(w2, OBJECT_PATH).sddl = null;
  assertStoppedAt(await run(w2), 'R1-9', 'UNAVAILABLE');
  const w3 = makeWorld();
  w3.securityToken = { ...w3.token!, userSid: OTHER };
  assert.match(check(await run(w3), 'R1-2').reason!, /different user/);
});

// ---------------------------------------------------------------- unavailable observations

test('s40 unavailable mandatory observations stop as UNAVAILABLE (never a pass, never an empty listing)', async () => {
  const w1 = makeWorld();
  w1.probeMissing.add(CONTAINER_PATH.toLowerCase());
  assertStoppedAt(await run(w1), 'R1-4', 'UNAVAILABLE');
  const w2 = makeWorld();
  node(w2, CONTAINER_PATH).readdirError = 'EACCES';
  assertStoppedAt(await run(w2), 'R1-5', 'UNAVAILABLE');
  const w3 = makeWorld();
  node(w3, BASE_PATH).lstatError = 'EBUSY';
  assertStoppedAt(await run(w3), 'R1-6', 'UNAVAILABLE');
  const w4 = makeWorld();
  w4.probeMissing.add(OBJECT_PATH.toLowerCase());
  assertStoppedAt(await run(w4), 'R1-8', 'UNAVAILABLE');
  const w5 = makeWorld();
  node(w5, OBJECT_PATH).lstatError = 'EPERM';
  assertStoppedAt(await run(w5), 'R1-8', 'UNAVAILABLE');
  // The object vanished: a contradicting observation (FAIL), not an unavailable one.
  const w6 = makeWorld();
  w6.nodes.delete(OBJECT_PATH.toLowerCase());
  node(w6, BASE_PATH).children = ['w10e'];
  const r6 = await run(w6);
  assert.equal(r6.stoppedAt, 'R1-8');
});

test('s40 an unexpected exception is an ERROR (exit 9) reported by its code only, and stops every dependent check', async () => {
  const w = makeWorld();
  (node(w, CONTAINER_PATH) as { identity: unknown }).identity = undefined; // a port answer the logic cannot handle
  const r = await run(w);
  assertStoppedAt(r, 'R1-4', 'ERROR');
  assert.match(check(r, 'R1-4').reason!, /^unexpected error \([A-Z]+\); details withheld$/);
  assert.equal(r.completion, 'ERROR');
  assertW10eNeverListed(w);
});

// ---------------------------------------------------------------- sanitization (R1-10)

test('s40 the report is sanitized: no paths, user or host names, fixture names, identities or SIDs, also for failures and exceptions', async () => {
  const forbidden = (w: World): string[] => [LOCAL, USER_NAME, CONTAINER, BASE, EVIDENCE, USER, w.ids.container.ino.toString(), w.ids.base.ino.toString(), w.ids.object.ino.toString(), w.ids.object.dev.toString()];
  const env = (w: World) => ({ ...w.env });
  const outputs: string[] = [];
  const scenario = async (w: World, listing = true): Promise<void> => {
    const r = await run(w, { listing });
    const s = sanitizeInputFor(env(w), 'D:\\work\\boardroom-new', EVIDENCE, r.secrets);
    const out = renderReport(r, { fingerprint: FP, revision: null, mode: 'standard', listingAuthorized: listing }, s);
    outputs.push(out.text);
    for (const f of forbidden(w)) assert.ok(!out.text.toLowerCase().includes(f.toLowerCase()), `output holds ${f}:\n${out.text}`);
    assert.doesNotMatch(out.text, /S-1-\d/);
    assert.doesNotMatch(out.text, /[A-Za-z]:\\/);
  };
  await scenario(makeWorld());
  await scenario(makeWorld(), false);
  const wr = makeWorld();
  node(wr, CONTAINER_PATH).identity = newId();
  await scenario(wr);
  const wi = makeWorld();
  node(wi, LOCAL).children!.push('br-s3-ZZZZZZZZZZZZZZZZZZZZZZZZ');
  await scenario(wi);
  // An exception whose message names a path, a user and a SID: reported by code only (ERROR), never by message.
  const we = makeWorld();
  we.probeThrows = `boom at ${CONTAINER_PATH} for ${USER} (${USER_NAME})`;
  await scenario(we);
  // A probe failure inside the guarded chain is unavailable; the message is never echoed.
  assert.ok(outputs.every((o) => /Sanitization: (PASS|WITHHELD)/.test(o)));
  assert.ok(outputs[0]!.includes('Completion: COMPLETE (exit 0)'));
  assert.ok(outputs[0]!.includes(`Historical evidence identity (examined, not this diagnostic): run ${HISTORICAL.runFolder}`));
  assert.ok(outputs[0]!.includes(`source fingerprint ${FP}`));
  assert.ok(outputs[0]!.includes('w10e is never listed'));
  // A reason that carries a path or a name is withheld or rewritten, never printed as is.
  const r = await run(makeWorld());
  const leaky: DiagnosticResult = { ...r, checks: r.checks.map((c, i) => (i === 3 ? { ...c, status: 'FAIL', reason: `odd ${CONTAINER_PATH} ${USER} ${BASE}` } : c)) };
  const s = sanitizeInputFor({ LOCALAPPDATA: LOCAL }, 'D:\\x', EVIDENCE, r.secrets);
  const out = renderReport(leaky, { fingerprint: FP, revision: null, mode: 'standard', listingAuthorized: true }, s);
  for (const f of [LOCAL, CONTAINER, BASE, USER, USER_NAME]) assert.ok(!out.text.includes(f), f);
});

// ---------------------------------------------------------------- gate

test('s40 gate: npm evidence, Windows, never under the test runner, the running fingerprint, no unknown options', () => {
  const base = [`--evidence=${EVIDENCE}`, `--confirm-read-only=${FP}`];
  const ok = evaluateGate(gateInput(base));
  assert.ok(ok.ok && !ok.usage && ok.mode === 'standard' && ok.listing === null);
  const refused = (i: GateInput, re: RegExp) => {
    const g = evaluateGate(i);
    assert.ok(!g.ok, JSON.stringify(i.argv));
    assert.match(g.reason, re);
  };
  refused(gateInput(base, { env: {} }), /runs only from "npm run recovery:w10"/);
  refused(gateInput(base, { env: { ...npmEnv, npm_lifecycle_script: `${RECOVERY_COMMAND} --x` } }), /runs only from/);
  refused(gateInput(base, { env: { ...npmEnv, npm_lifecycle_event: 'native:s3' } }), /runs only from/);
  refused(gateInput(base, { env: { ...npmEnv, NODE_TEST_CONTEXT: 'child-v8' } }), /test runner/);
  refused(gateInput(base, { platform: 'linux' }), /only on Windows/);
  refused(gateInput([`--evidence=${EVIDENCE}`, '--confirm-read-only=fedcba9876543210']), /does not equal the running source fingerprint/);
  refused(gateInput([`--evidence=${EVIDENCE}`, `--confirm-read-only=${HISTORICAL.fingerprint}`]), /HISTORICAL tested fingerprint/);
  refused(gateInput([`--confirm-read-only=${FP}`]), /--evidence=.* is required/);
  refused(gateInput([`--evidence=${EVIDENCE}`]), /--confirm-read-only=.* is required/);
  refused(gateInput([...base, `--authorize-base-listing=${FP}`]), /must be exactly/);
  refused(gateInput([...base, `--authorize-base-listing=${HISTORICAL.fingerprint}:${HISTORICAL.runFolder}`]), /must be exactly/);
  refused(gateInput([...base, '--evidence-only', `--authorize-base-listing=${FP}:${HISTORICAL.runFolder}`]), /cannot be combined/);
  refused(gateInput([...base, base[0]!]), /more than once/);
  for (const opt of ['--remove', '--delete', '--repair', '--adopt', '--recover', '--force', '--fix', '--rmdir', '--write-report']) refused(gateInput([...base, opt]), /unknown option/);
  const listed = evaluateGate(gateInput([...base, `--authorize-base-listing=${FP}:${HISTORICAL.runFolder}`]));
  assert.ok(listed.ok && !listed.usage && baseListingIssued(listed.listing));
  const evOnly = evaluateGate(gateInput([...base, '--evidence-only']));
  assert.ok(evOnly.ok && !evOnly.usage && evOnly.mode === 'evidence-only' && evOnly.listing === null);
  const usage = evaluateGate(gateInput([]));
  assert.ok(usage.ok && usage.usage);
});

// ---------------------------------------------------------------- static guarantees

const TOOL = path.join(REPO, 'tools', 'recovery-w10');
const toolFiles = (): string[] => fs.readdirSync(TOOL).filter((f) => f.endsWith('.ts')).sort();

test('s40 static: the diagnostic has no mutation capability, no dormant switch, and lists only in one guarded place', () => {
  assert.deepEqual(toolFiles(), ['diagnostic.ts', 'expectations.ts', 'gate.ts', 'historical.ts', 'ports.ts', 'report.ts', 'run.ts', 'windows-ports.ts']);
  const MUTATING = /(?<!process\.stdout\.)\b(mkdir|mkdtemp|writeFile|appendFile|createWriteStream|rmdir|rm|unlink|rename|copyFile|cp|symlink|link|chmod|chown|lchown|utimes|lutimes|truncate|ftruncate|futimes|fchmod|fchown|fsync|write|writev|open|opendir)(Sync)?\(/;
  for (const f of toolFiles()) {
    const text = readSourceText(path.join(TOOL, f));
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, MUTATING, `${f}: a mutating file-system call`);
    assert.doesNotMatch(code, /from '[^']*(native-env|cleanup|helper-native|integration|journal-file|writer-lock|exclusive-file|processes|evidence)\.ts'/, `${f}: imports a module that can create, remove, write or start helpers`);
    assert.doesNotMatch(code, /child_process|\bspawn\(|\bexecFile|\bfork\(/, `${f}: starts processes directly (only the reviewed probe runner may)`);
    assert.doesNotMatch(code, /local-detail\.json/, `${f}: reads the unsanitized local detail`);
    assert.doesNotMatch(code, /createPrivate|createRunContainer|createCaseBase|cleanupContainer|cleanupBase|runWithBase|removeFixture/, `${f}: a creation or removal routine`);
    assert.doesNotMatch(code, /'--(remove|delete|repair|adopt|recover|force|fix|cleanup|rmdir)\b/, `${f}: a removal or repair option (also dormant)`);
  }
  // Only windows-ports.ts touches node:fs, and only to read.
  const fsUsers = toolFiles().filter((f) => /from 'node:fs'/.test(readSourceText(path.join(TOOL, f))));
  assert.deepEqual(fsUsers, ['windows-ports.ts']);
  const wp = readSourceText(path.join(TOOL, 'windows-ports.ts'));
  assert.deepEqual([...new Set(wp.match(/fs\.\w+(\.\w+)?/g) ?? [])].sort(), ['fs.lstatSync', 'fs.readFileSync', 'fs.readdirSync', 'fs.realpathSync.native']);
  // readdir is called in exactly one place, the guarded listing; readFile only for evidence.
  const diag = readSourceText(path.join(TOOL, 'diagnostic.ts'));
  assert.equal((diag.match(/ports\.readdir\(/g) ?? []).length, 1);
  assert.ok(diag.indexOf('ports.readdir(') > diag.indexOf('async function guardedList('));
  assert.ok(diag.indexOf('ports.readdir(') < diag.indexOf('function chainLabel('));
  assert.equal(toolFiles().filter((f) => /ports\.readFile\(/.test(readSourceText(path.join(TOOL, f)))).join(), 'historical.ts');
  // The ports interface itself has no mutating member.
  const ports = readSourceText(path.join(TOOL, 'ports.ts'));
  const members = [...ports.matchAll(/^\s{2}(\w+)[(:]/gm)].map((m) => m[1]).sort();
  assert.deepEqual(members, ['attributes', 'env', 'knownLocal', 'lstat', 'platform', 'readFile', 'readdir', 'realpath', 'security', 'token']);
});

test('s40 static: one npm entry point, outside test:all and the native suite; the native suite and its runner are untouched', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts[RECOVERY_SCRIPT], RECOVERY_COMMAND);
  assert.equal(Object.values(pkg.scripts).filter((c) => c.includes('recovery-w10')).length, 1);
  for (const s of SUITES) assert.doesNotMatch(s.args.join(' '), /recovery/);
  for (const h of ['prerecovery:w10', 'postrecovery:w10']) assert.equal(pkg.scripts[h], undefined);
  // Nothing outside the tool and its test imports it; the native runner does not know it.
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
  const users = ['src', 'tools', 'test'].flatMap((d) => walk(path.join(REPO, d))).filter((f) => f.endsWith('.ts') && /recovery-w10/.test(readSourceText(f)));
  const rel = users.map((f) => path.relative(REPO, f).split(path.sep).join('/')).filter((f) => !f.startsWith('tools/recovery-w10/')).sort();
  assert.deepEqual(rel, ['test/s3/s40-recovery-diagnostic.test.ts', 'test/s3/s41-recovery-runner-refusal.test.ts', 'test/s3/support/recovery-fake-ports.ts']);
});
