/**
 * R1-1 — historical evidence (Assignment 005B.3F.4D; recovery package
 * revision 2, sections 3.2 and 4.2).
 *
 * Reads three files of the retained Stage D Run 2 report folder, which may
 * lie in an earlier extracted workspace: `gate.json`, `ledger.jsonl` and the
 * sanitized `report.json`. `local-detail.json` is never read (it holds
 * unsanitized paths) and nothing in the folder is written, renamed or
 * removed. Everything returned here is HISTORICAL evidence (what the run
 * recorded); present observations come later (R1-2 to R1-9) and are never
 * mixed with it.
 *
 * Not required, because it was never recorded (F-3F4C-9): the helper's
 * process ID, process creation time and exit time. No substitute is sought.
 * Nothing here establishes creation provenance for `w10e`: its registration
 * is an observation (provenance `observed`), and is reported as such.
 *
 * Fail closed: any missing, unreadable, malformed, contradictory or
 * unexpected value stops the diagnostic. Reasons are fixed texts: never a
 * path, a name, an identity or a value read from the evidence.
 */
import path from 'node:path';
import { codeOf, fold, type Identity, lexicallyPlain, parseIdentityText, sameIdentity } from '../../test/native-s3/support/boundary.ts';
import { caseBaseNameOk, containerNameOk } from '../../test/native-s3/support/container.ts';
import { EVIDENCE_FILES, EVIDENCE_MAX_BYTES, HISTORICAL, LEDGER_EVENTS } from './expectations.ts';
import type { RecoveryPorts } from './ports.ts';

/** What R1-1 established from the historical evidence (kept in memory only; never printed). */
export interface HistoricalFacts {
  container: { name: string; identity: Identity };
  base: { name: string; identity: Identity };
  /** The identity Node observed when the run registered w10e (provenance `observed`): continuity reference only. */
  object: { identity: Identity };
  /** Whether the ledger holds the object-intent line for w10e (expected from the code; a gap for review when absent). */
  intentPresent: boolean;
  /** Whether report.json recorded the tested revision (null when the workspace had no .git). */
  revisionRecorded: boolean;
}

export type HistoricalOutcome =
  | { ok: true; facts: HistoricalFacts; notes: string[] }
  | { ok: false; status: 'FAIL' | 'UNAVAILABLE'; reason: string; notes: string[] };

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

class Stop extends Error {
  readonly status: 'FAIL' | 'UNAVAILABLE';
  constructor(status: 'FAIL' | 'UNAVAILABLE', reason: string) {
    super(reason);
    this.status = status;
  }
}
const fail = (reason: string): never => {
  throw new Stop('FAIL', reason);
};

/** The folder name runFolderName('D', startedAt) gives (evidence.ts). */
function folderOf(stage: string, startedAt: string): string {
  return `${stage}-${startedAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`;
}

function identityOf(text: unknown, what: string): Identity {
  if (typeof text !== 'string') return fail(`${what}: no identity recorded`);
  const id = parseIdentityText(text);
  if (id === null || id.birth === null) return fail(`${what}: the recorded identity is not complete (volume, file ID and creation time required)`);
  return id;
}

/**
 * Reads one evidence file: a plain file (not a link) directly in the
 * verified folder, bounded, and unchanged (identity) across the read.
 */
function readEvidence(ports: RecoveryPorts, dir: string, name: string, max: number): string {
  const p = path.win32.join(dir, name);
  let before;
  try {
    before = ports.lstat(p);
  } catch (e) {
    throw new Stop(codeOf(e) === 'ENOENT' ? 'FAIL' : 'UNAVAILABLE', `${name}: ${codeOf(e) === 'ENOENT' ? 'missing from the evidence folder' : `cannot be inspected (${codeOf(e)})`}`);
  }
  if (before.kind !== 'file') fail(`${name}: not a plain file (${before.kind})`);
  let text: string;
  try {
    text = ports.readFile(p, max);
  } catch (e) {
    const c = (e as NodeJS.ErrnoException | null)?.code;
    throw c === 'EFBIG' ? new Stop('FAIL', `${name}: larger than expected (more than ${max} bytes)`) : new Stop('UNAVAILABLE', `${name}: cannot be read (${codeOf(e)})`);
  }
  let after;
  try {
    after = ports.lstat(p);
  } catch (e) {
    throw new Stop('UNAVAILABLE', `${name}: vanished while it was read (${codeOf(e)})`);
  }
  if (after.kind !== 'file' || !sameIdentity(after.identity, before.identity)) fail(`${name}: changed while it was read`);
  return text;
}

/** The evidence folder: absolute, plain, named exactly as the target run, a plain directory, reached without a link. */
function verifyFolder(ports: RecoveryPorts, dir: string): void {
  if (!lexicallyPlain(dir, ports) || path.win32.parse(dir).root === dir) fail('the evidence folder is not a plain absolute path');
  if (path.win32.basename(dir) !== HISTORICAL.runFolder) fail('the evidence folder is not the expected historical run folder (wrong folder)');
  // Never read evidence from inside a %LOCALAPPDATA%\br-s3-* entry (that is the object under investigation, never a report location).
  const local = ports.env('LOCALAPPDATA');
  if (local !== undefined && local.length > 3) {
    const rel = path.win32.relative(fold(ports, local), fold(ports, dir));
    if (rel !== '' && !rel.startsWith('..') && !path.win32.isAbsolute(rel) && rel.split('\\')[0]!.startsWith('br-s3-')) fail('the evidence folder lies inside a fixture container; refused');
  }
  let st;
  try {
    st = ports.lstat(dir);
  } catch (e) {
    throw new Stop(codeOf(e) === 'ENOENT' ? 'FAIL' : 'UNAVAILABLE', codeOf(e) === 'ENOENT' ? 'the evidence folder does not exist (wrong folder)' : `the evidence folder cannot be inspected (${codeOf(e)})`);
  }
  if (st.kind !== 'dir') fail(`the evidence folder is not a plain directory (${st.kind})`);
  let real: string;
  try {
    real = ports.realpath(dir);
  } catch (e) {
    throw new Stop('UNAVAILABLE', `the evidence folder cannot be resolved (${codeOf(e)})`);
  }
  if (fold(ports, real) !== fold(ports, dir)) fail('the evidence folder is reached through a link, junction, subst drive or short name');
}

function parseJson(text: string, name: string): Json {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return fail(`${name}: not valid JSON`);
  }
  if (!isObj(v)) fail(`${name}: not a JSON object`);
  return v as Json;
}

interface LedgerLine {
  event: (typeof LEDGER_EVENTS)[number];
  [k: string]: unknown;
}

function parseLedger(text: string): LedgerLine[] {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length === 0) fail('ledger.jsonl: empty');
  return lines.map((l) => {
    if (l.trim() === '') fail('ledger.jsonl: blank line inside the ledger');
    let v: unknown;
    try {
      v = JSON.parse(l);
    } catch {
      return fail('ledger.jsonl: a line is not valid JSON (torn or edited ledger)');
    }
    if (!isObj(v) || typeof v.event !== 'string' || typeof v.at !== 'string') return fail('ledger.jsonl: a line is not a ledger event');
    if (!(LEDGER_EVENTS as readonly string[]).includes(v.event)) return fail('ledger.jsonl: unknown ledger event');
    return v as LedgerLine;
  });
}

function checkLedger(events: LedgerLine[], notes: string[]): { container: HistoricalFacts['container']; base: HistoricalFacts['base']; object: HistoricalFacts['object']; intentPresent: boolean } {
  const of = (e: string) => events.filter((x) => x.event === e);
  // Completion: the run finished its accounting (one run-complete, the last line).
  if (of('run-complete').length !== 1 || events.at(-1)!.event !== 'run-complete') fail('ledger.jsonl: the run did not complete its accounting (run-complete missing, repeated or not last)');
  notes.push('ledger: complete (run-complete is the last of the recorded events)');
  // The run container: one intent, one registration (helper-created), one cleanup that left it.
  const ci = of('container-intent');
  const cr = of('container-registered');
  const cc = of('container-cleanup');
  if (ci.length !== 1 || cr.length !== 1 || cc.length !== 1) fail('ledger.jsonl: not exactly one run container intent, registration and cleanup');
  const cname = cr[0]!.container;
  if (typeof cname !== 'string' || !containerNameOk(cname) || ci[0]!.container !== cname || cc[0]!.container !== cname) fail('ledger.jsonl: the run container records do not name one well-formed container');
  if (cr[0]!.provenance !== 'created') fail('ledger.jsonl: the run container was not registered from the helper\'s own result');
  if (cc[0]!.removed !== false) fail('ledger.jsonl: the run container cleanup does not record it as retained');
  const container = { name: cname as string, identity: identityOf(cr[0]!.identity, 'run container registration') };
  notes.push('ledger: run container registered once with a creation-bound identity (helper result); retained at cleanup');
  // The case bases: seven intents and registrations in this container, each with one cleanup.
  const bi = of('base-intent');
  const br = of('base-registered');
  if (bi.length !== HISTORICAL.fixtures.basesCreated || br.length !== HISTORICAL.fixtures.basesCreated) fail('ledger.jsonl: the number of case bases differs from the expected run');
  const names = bi.map((b) => b.base);
  if (names.some((n) => typeof n !== 'string' || !caseBaseNameOk(n)) || new Set(names).size !== names.length) fail('ledger.jsonl: case base names are malformed or repeated');
  if (bi.some((b) => b.container !== cname)) fail('ledger.jsonl: a case base intent names another container');
  if (br.map((b) => b.base).sort().join('\n') !== [...(names as string[])].sort().join('\n')) fail('ledger.jsonl: case base registrations do not match their intents');
  // The objects: 14 registrations; only w10e without creation evidence.
  const or = of('object-registered');
  if (or.length !== HISTORICAL.fixtures.objectsCreated) fail('ledger.jsonl: the number of registered objects differs from the expected run');
  if (or.some((o) => typeof o.base !== 'string' || !names.includes(o.base))) fail('ledger.jsonl: an object is registered in an unknown base');
  const w = or.filter((o) => o.rel === HISTORICAL.object);
  if (w.length !== 1) fail('ledger.jsonl: not exactly one registration of the W10 object');
  const wo = w[0]!;
  if (wo.kind !== HISTORICAL.objectKind) fail('ledger.jsonl: the W10 object is not registered as helper output');
  if (wo.provenance !== 'observed') fail('ledger.jsonl: the W10 object is not registered with provenance observed (unexpected provenance)');
  if (or.some((o) => o !== wo && o.provenance !== 'created')) fail('ledger.jsonl: another object lacks creation evidence (unexpected for this run)');
  const bname = wo.base as string;
  if (or.filter((o) => o.base === bname).length !== 1) fail('ledger.jsonl: the W10 base holds other registered objects');
  const baseReg = br.find((b) => b.base === bname)!;
  const base = { name: bname, identity: identityOf(baseReg.identity, 'W10 base registration') };
  const object = { identity: identityOf(wo.identity, 'W10 object registration') };
  notes.push('ledger: W10 base registered with a creation-bound identity (helper result)');
  notes.push('ledger: W10 object registered once, provenance observed (an observation at registration, not creation evidence)');
  // Distinct objects: the three identities must name three different objects.
  const ids = [container.identity, base.identity, object.identity];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (ids[i]!.dev === ids[j]!.dev && ids[i]!.ino === ids[j]!.ino) fail('ledger.jsonl: two of the recorded identities name the same object (contradictory evidence)');
  // Intent for w10e: expected from the code (helperTarget appends it before the helper starts); its absence is a gap, not a stop.
  const intents = of('object-intent').filter((o) => o.base === bname && o.rel === HISTORICAL.object);
  if (intents.length > 1) fail('ledger.jsonl: the W10 object intent is repeated');
  if (intents.length === 1 && intents[0]!.kind !== HISTORICAL.objectKind) fail('ledger.jsonl: the W10 object intent has an unexpected kind');
  const intentPresent = intents.length === 1;
  if (intentPresent && events.indexOf(intents[0]!) > events.indexOf(wo)) fail('ledger.jsonl: the W10 object intent follows its registration (contradictory order)');
  notes.push(intentPresent ? 'ledger: the W10 object intent precedes its registration (announced before the helper ran)' : 'ledger: the W10 object intent is ABSENT (evidence gap for Architect review; the other rows still apply)');
  // Cleanup accounting: one cleanup per base; the W10 base removed nothing and left two; the others left nothing.
  const cl = of('cleanup');
  if (cl.length !== names.length || new Set(cl.map((c) => c.base)).size !== names.length || cl.some((c) => !names.includes(c.base))) fail('ledger.jsonl: not exactly one cleanup record per case base');
  for (const c of cl) {
    if (typeof c.removed !== 'number' || typeof c.left !== 'number') fail('ledger.jsonl: a cleanup record is malformed');
    if (c.base === bname ? c.removed !== HISTORICAL.w10Cleanup.removed || c.left !== HISTORICAL.w10Cleanup.left : c.left !== 0) fail('ledger.jsonl: the cleanup accounting differs from the expected run');
  }
  const removed = cl.reduce((s, c) => s + (c.removed as number), 0) + cl.filter((c) => c.left === 0).length;
  if (removed !== HISTORICAL.fixtures.removed) fail('ledger.jsonl: the removed count differs from the expected run');
  notes.push(`ledger: cleanup accounting ${HISTORICAL.fixtures.basesCreated} bases, ${HISTORICAL.fixtures.objectsCreated} objects, ${HISTORICAL.fixtures.removed} removed, ${HISTORICAL.fixtures.left} left (the W10 base and its object)`);
  return { container, base, object, intentPresent };
}

function checkReport(r: Json, ledger: { container: string; base: string }, notes: string[]): boolean {
  if (r.schemaVersion !== HISTORICAL.reportSchema || r.tool !== HISTORICAL.reportTool || r.stage !== HISTORICAL.stage) fail('report.json: not a stage D report of the native suite (schema, tool or stage)');
  const src = r.source;
  if (!isObj(src) || src.sourceFingerprint !== HISTORICAL.fingerprint) fail('report.json: the source fingerprint is not the historical tested fingerprint (wrong run)');
  const s = src as Json;
  if (s.gitRevision !== null && s.gitRevision !== HISTORICAL.revisionPrefix) fail('report.json: the recorded revision is not the historical tested revision (wrong run)');
  if (typeof r.startedAt !== 'string' || folderOf(HISTORICAL.stage, r.startedAt) !== HISTORICAL.runFolder) fail('report.json: the run start does not match the evidence folder (wrong run)');
  if (r.exitCode !== HISTORICAL.exitCode) fail('report.json: the exit code differs from the expected run');
  const t = r.totals;
  if (!isObj(t) || Object.entries(HISTORICAL.totals).some(([k, v]) => t[k] !== v) || Object.keys(t).length !== Object.keys(HISTORICAL.totals).length) fail('report.json: the case totals differ from the expected run');
  if (!Array.isArray(r.cases) || r.cases.length !== HISTORICAL.caseCount) fail('report.json: the case list differs from the expected run');
  const cases = r.cases as unknown[];
  if (cases.some((c) => !isObj(c) || !Array.isArray(c.settlement) || (c.settlement as unknown[]).some((p) => !isObj(p) || p.outcome === 'unresolved'))) fail('report.json: a case records an unresolved process');
  if (!Array.isArray(r.unresolvedProcesses) || r.unresolvedProcesses.length !== 0) fail('report.json: the run records an unresolved process (or none was reported)');
  notes.push('report: no unresolved process');
  const w10 = cases.filter((c) => isObj(c) && c.id === HISTORICAL.w10CaseId);
  if (w10.length !== 1) fail('report.json: not exactly one S3-W10 case');
  const wc = w10[0] as Json;
  if (wc.evidence !== 'native' || wc.outcome !== 'PASS' || !Array.isArray(wc.detail)) fail('report.json: the S3-W10 case is not a native PASS');
  const detail = wc.detail as unknown[];
  if (detail.filter((d) => d === HISTORICAL.helperNote).length !== 1) fail('report.json: the S3-W10 helper outcome (created-unverifiable, win32 5, exit 0, streams clean) is not recorded');
  if (detail.filter((d) => d === HISTORICAL.readBackNote).length !== 1) fail('report.json: the S3-W10 read-back note is not recorded');
  notes.push('report: S3-W10 helper outcome created-unverifiable (win32 5), exit 0, streams clean (no identity bound by the helper)');
  const f = r.fixtures;
  if (!isObj(f)) return fail('report.json: no fixture accounting');
  const fx = f as Json;
  const want = HISTORICAL.fixtures;
  if (fx.basesCreated !== want.basesCreated || fx.objectsCreated !== want.objectsCreated || fx.removed !== want.removed || fx.vanished !== want.vanished || !Array.isArray(fx.left) || fx.left.length !== want.left) fail('report.json: the fixture accounting differs from the expected run');
  const left = fx.left as unknown[];
  const okItem = (l: unknown): l is Json => isObj(l) && l.caseId === HISTORICAL.w10CaseId && l.base === ledger.base && l.container === ledger.container && l.declared !== true;
  if (!left.every(okItem)) fail('report.json: a left item is not the W10 base or its object, or names another base or container');
  const objItem = (left as Json[]).filter((l) => l.rel === HISTORICAL.object);
  const baseItem = (left as Json[]).filter((l) => l.rel === '');
  if (objItem.length !== 1 || baseItem.length !== 1) fail('report.json: the left items are not exactly the W10 base and its object');
  if (objItem[0]!.descriptor !== HISTORICAL.descriptor || objItem[0]!.provenance !== 'observed') fail('report.json: the W10 object is not recorded as empty-dacl with provenance observed');
  const c = fx.container;
  if (!isObj(c) || c.name !== ledger.container || c.status !== 'left') fail('report.json: the run container is not recorded as retained (or names another container)');
  if (!Array.isArray(fx.runLeft) || fx.runLeft.length !== 1 || !isObj(fx.runLeft[0]) || (fx.runLeft[0] as Json).base !== ledger.container) fail('report.json: the run-level left record is not exactly the retained container');
  notes.push('report: fixture accounting agrees with the ledger (the W10 base and its object left; the container retained)');
  const san = r.sanitization;
  if (!isObj(san) || san.status !== 'PASS') fail('report.json: the report does not record a passed sanitization check');
  return s.gitRevision !== null;
}

/** R1-1. Never throws for evidence problems: returns FAIL or UNAVAILABLE with a fixed reason. */
export function readHistoricalEvidence(ports: RecoveryPorts, evidenceDir: string): HistoricalOutcome {
  const notes: string[] = [];
  try {
    verifyFolder(ports, evidenceDir);
    notes.push(`evidence folder: the expected run folder ${HISTORICAL.runFolder}, a plain directory reached without a link`);
    const gate = parseJson(readEvidence(ports, evidenceDir, EVIDENCE_FILES.gate, EVIDENCE_MAX_BYTES.gate), EVIDENCE_FILES.gate);
    if (gate.stage !== HISTORICAL.stage || gate.fingerprint !== HISTORICAL.fingerprint) fail('gate.json: not the historical stage D run on the tested fingerprint (wrong run)');
    notes.push(`gate: stage D on the historical tested fingerprint ${HISTORICAL.fingerprint}`);
    const events = parseLedger(readEvidence(ports, evidenceDir, EVIDENCE_FILES.ledger, EVIDENCE_MAX_BYTES.ledger));
    const l = checkLedger(events, notes);
    const report = parseJson(readEvidence(ports, evidenceDir, EVIDENCE_FILES.report, EVIDENCE_MAX_BYTES.report), EVIDENCE_FILES.report);
    const revisionRecorded = checkReport(report, { container: l.container.name, base: l.base.name }, notes);
    notes.push(revisionRecorded ? `report: tested revision ${HISTORICAL.revisionPrefix} recorded` : 'report: no revision recorded (workspace without .git); the fingerprint identifies the run');
    notes.push('not recorded and not required (F-3F4C-9): helper process ID, process creation time, exit time');
    return { ok: true, facts: { container: l.container, base: l.base, object: l.object, intentPresent: l.intentPresent, revisionRecorded }, notes };
  } catch (e) {
    if (e instanceof Stop) return { ok: false, status: e.status, reason: e.message, notes };
    throw e;
  }
}
