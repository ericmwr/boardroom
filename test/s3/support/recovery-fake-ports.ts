/**
 * In-memory ports and synthetic evidence for the W10 recovery diagnostic
 * tests (s40; Assignment 005B.3F.4D). EC-2 only: nothing here touches the
 * host file system, starts a process or proves Windows behaviour.
 *
 * Every path is a simulated Windows path of one fake world (a fake Local
 * folder holding a retained run container, its W10 base and `w10e`, plus a
 * fake historical evidence folder). A path outside the world is answered
 * with a namespace-leak error (ESIMLEAK) and recorded, so a test fails if
 * anything reaches for the host instead of the injected world. Every
 * property the diagnostic reads from the ports is recorded, so a test can
 * show that no operation outside the read-only set was even looked up.
 */
import path from 'node:path';
import type { AttributeFact, Identity, SecurityFact, StatFact } from '../../native-s3/support/boundary.ts';
import type { TokenInfo } from '../../../src/readiness/sddl.ts';
import type { RecoveryPorts } from '../../../tools/recovery-w10/ports.ts';
import { HISTORICAL } from '../../../tools/recovery-w10/expectations.ts';
import { OTHER, PRIVATE_SDDL, TOKEN, USER } from './native-fixture-ports.ts';

const P = path.win32;

export const USER_NAME = 'fixtureuser7';
export const LOCAL = `C:\\Users\\${USER_NAME}\\AppData\\Local`;
export const CONTAINER = 'br-s3-AbCdEfGhIjKlMnOpQrStUvWx';
export const BASE = 'b-ZyXwVuTsRqPoNmLkJiHgFeDc';
export const OBJECT = HISTORICAL.object;
export const EVIDENCE = `D:\\work\\boardroom-${USER_NAME}\\diagnostics-output\\native-s3\\${HISTORICAL.runFolder}`;
export const CONTAINER_PATH = P.join(LOCAL, CONTAINER);
export const BASE_PATH = P.join(CONTAINER_PATH, BASE);
export const OBJECT_PATH = P.join(BASE_PATH, OBJECT);
export const EMPTY_DACL = `O:${USER}D:PAI`;
export { OTHER, PRIVATE_SDDL, TOKEN, USER };

export interface FakeNode {
  kind: StatFact['kind'];
  identity: Identity;
  attr: AttributeFact | null;
  sddl: string | null;
  children?: string[];
  text?: string;
  /** Inject an lstat error code (EACCES, ...). */
  lstatError?: string;
  readdirError?: string;
  /** Identity reported on the Nth lstat and later (simulates a replacement between checks). */
  replacedAfter?: { lstats: number; identity: Identity };
  lstats?: number;
}

let serial = 1000n;
export function newId(): Identity {
  serial += 7n;
  return { dev: 3735928559n, ino: 281474976710656n + serial, birth: 1766285918000000000n + serial * 100n };
}
export const idText = (i: Identity): string => `${i.dev}:${i.ino}:${i.birth ?? '-'}`;

/** Identities of the three investigated objects (what the ledger records). */
export interface WorldIds {
  container: Identity;
  base: Identity;
  object: Identity;
}

// ---------------------------------------------------------------- synthetic historical evidence

const OTHER_BASES = ['b-AAAAAAAAAAAAAAAAAAAAAAA1', 'b-AAAAAAAAAAAAAAAAAAAAAAA2', 'b-AAAAAAAAAAAAAAAAAAAAAAA3', 'b-AAAAAAAAAAAAAAAAAAAAAAA4', 'b-AAAAAAAAAAAAAAAAAAAAAAA5', 'b-AAAAAAAAAAAAAAAAAAAAAAA6'];
const OTHER_OBJECTS = [3, 1, 2, 2, 2, 3];
const STARTED = '2026-12-21T02:58:38.412Z';

export interface LedgerOptions {
  intent?: 'before' | 'absent' | 'after';
  objectProvenance?: string;
  omitRunComplete?: boolean;
  tornLine?: boolean;
  objectIdentity?: string;
  containerIdentity?: string;
}

/** A ledger as tools/native-s3/run.ts writes it for Stage D Run 2 (synthetic values). */
export function ledgerText(ids: WorldIds, o: LedgerOptions = {}): string {
  const ev: Record<string, unknown>[] = [];
  let t = 0;
  const at = () => `2026-12-21T02:58:${String(38 + Math.floor(t++ / 10)).padStart(2, '0')}.000Z`;
  const push = (e: Record<string, unknown>) => ev.push({ at: at(), ...e });
  push({ event: 'container-intent', container: CONTAINER });
  push({ event: 'container-registered', container: CONTAINER, identity: o.containerIdentity ?? idText(ids.container), provenance: 'created' });
  OTHER_BASES.forEach((b, i) => {
    push({ event: 'base-intent', base: b, container: CONTAINER });
    push({ event: 'base-registered', base: b, identity: idText(newId()) });
    for (let k = 0; k < OTHER_OBJECTS[i]!; k++) {
      push({ event: 'object-intent', base: b, rel: `o${k}`, kind: 'dir' });
      push({ event: 'object-registered', base: b, rel: `o${k}`, kind: 'dir', identity: idText(newId()), provenance: 'created' });
    }
    push({ event: 'cleanup', base: b, removed: OTHER_OBJECTS[i]!, left: 0 });
  });
  push({ event: 'base-intent', base: BASE, container: CONTAINER });
  push({ event: 'base-registered', base: BASE, identity: idText(ids.base) });
  const intent = { event: 'object-intent', base: BASE, rel: OBJECT, kind: 'helper-dir' };
  if ((o.intent ?? 'before') === 'before') push(intent);
  push({ event: 'object-registered', base: BASE, rel: OBJECT, kind: 'helper-dir', identity: o.objectIdentity ?? idText(ids.object), provenance: o.objectProvenance ?? 'observed' });
  if (o.intent === 'after') push(intent);
  push({ event: 'cleanup', base: BASE, removed: 0, left: 2 });
  push({ event: 'container-cleanup', container: CONTAINER, removed: false, reason: 'contains objects that were left in place; not removed' });
  if (o.omitRunComplete !== true) push({ event: 'run-complete' });
  const lines = ev.map((e) => JSON.stringify(e));
  if (o.tornLine === true) lines.push('{"at":"2026-12-21T02:59:00.000Z","event":"clea');
  return `${lines.join('\n')}\n`;
}

const CASE_IDS = ['S3-W02', 'S3-W03', 'S3-W04', 'S3-W06', 'S3-W07', 'S3-W09', 'S3-W10', 'S3-W11', 'S3-W16', 'S3-W17', 'S3-W05', 'S3-W12', 'S3-W13', 'S3-W14', 'S3-W24', 'S3-W25', 'S3-W26', 'S3-W28', 'S3-W29'];

/** A sanitized report.json shaped as tools/native-s3/run.ts writes it (schema 5; only the fields the diagnostic reads are meaningful). */
export function reportObject(): Record<string, unknown> {
  const cases = CASE_IDS.map((id, i) => ({
    id,
    title: id,
    evidence: i < 7 ? 'native' : 'not-run',
    expected: '',
    outcome: i < 7 ? 'PASS' : 'SKIP',
    detail: id === 'S3-W10' ? [HISTORICAL.helperNote, HISTORICAL.readBackNote, "removal: by the registry cleanup after this body, non-recursively, through the base's delete-child right (reported in the fixture accounting)"] : i < 7 ? ['ok'] : ['not run: S3-W10: a fixture was left in place'],
    bodyError: null,
    cleanupError: id === 'S3-W10' ? 'fixture left in place' : null,
    fixtures: { basesCreated: 0, objectsCreated: 0, removed: 0, left: [], vanished: 0, bases: [] },
    processes: [],
    settlement: i < 7 ? [{ role: 'helper (direct run)', outcome: 'ended', how: 'observed exit' }] : [],
    cleanupSkipped: null,
    excluded: [],
    assertions: [],
    durationMs: 1,
  }));
  const left = [
    { base: BASE, container: CONTAINER, rel: OBJECT, reason: 'not removed: not proven created by this run (observed: the helper reported created-unverifiable (no identity))', caseId: 'S3-W10', path: `%LOCALAPPDATA%\\${CONTAINER}\\${BASE}\\${OBJECT}`, descriptor: 'empty-dacl', provenance: 'observed', declared: false },
    { base: BASE, container: CONTAINER, rel: '', reason: 'contains an object that was left in place', caseId: 'S3-W10', path: `%LOCALAPPDATA%\\${CONTAINER}\\${BASE}`, declared: false },
  ];
  return {
    schemaVersion: 5,
    tool: 'boardroom-s3-native-suite',
    toolVersion: '0.5.2',
    assignment: '005B.3F.4A',
    stage: 'D',
    tier: 'ec3b',
    startedAt: STARTED,
    endedAt: '2026-12-21T02:59:01.000Z',
    source: { gitRevision: HISTORICAL.revisionPrefix, sourceFingerprint: HISTORICAL.fingerprint },
    cases,
    totals: { ...HISTORICAL.totals },
    fixtures: { basesCreated: 7, objectsCreated: 14, removed: 19, left, vanished: 0, bases: [], layout: 'design-r', container: { name: CONTAINER, status: 'left', reason: 'contains objects that were left in place; not removed' }, runLeft: [{ base: CONTAINER, container: CONTAINER, rel: '', reason: 'contains objects that were left in place; not removed', provenance: 'created', path: `%LOCALAPPDATA%\\${CONTAINER}`, declared: false }] },
    leftovers: { before: [], after: [CONTAINER] },
    unresolvedProcesses: [],
    stop: 'S3-W10: a fixture was left in place',
    exitCode: 3,
    sanitization: { status: 'PASS', findings: [] },
  };
}

export const gateObject = (): Record<string, unknown> => ({ stage: 'D', fingerprint: HISTORICAL.fingerprint, token: 'ab'.repeat(24), at: STARTED });

// ---------------------------------------------------------------- the fake world

export interface Call {
  op: string;
  path: string;
}

export interface World {
  nodes: Map<string, FakeNode>;
  ids: WorldIds;
  env: Record<string, string>;
  known: string | null;
  token: TokenInfo | null;
  calls: Call[];
  /** Every port property the code under test looked up. */
  accessed: Set<string>;
  /** Paths whose realpath differs (a link above them). */
  realpathAlias: Set<string>;
  /** Paths whose probe answer is missing (null). */
  probeMissing: Set<string>;
  /** Make security() answer with this token instead of the world token. */
  securityToken?: TokenInfo | null;
  /** Make the probe throw with a message that names a path (sanitization test). */
  probeThrows?: string;
}

const key = (p: string): string => p.toLowerCase();
const dirNode = (sddl: string | null = PRIVATE_SDDL, children: string[] = []): FakeNode => ({ kind: 'dir', identity: newId(), attr: { directory: true, reparsePoint: false }, sddl, children });

export interface WorldOptions {
  ledger?: LedgerOptions;
  report?: (r: Record<string, unknown>) => void;
  gate?: (g: Record<string, unknown>) => void;
}

/** The expected world: Local holds the container (and unrelated entries), the container the base, the base w10e; the evidence folder holds the three files. */
export function makeWorld(o: WorldOptions = {}): World {
  const nodes = new Map<string, FakeNode>();
  const set = (p: string, n: FakeNode) => nodes.set(key(p), n);
  for (const c of ['C:\\', 'C:\\Users', `C:\\Users\\${USER_NAME}`, `C:\\Users\\${USER_NAME}\\AppData`]) set(c, dirNode());
  set(LOCAL, dirNode(PRIVATE_SDDL, ['Microsoft', 'Temp', CONTAINER, 'Packages']));
  set(CONTAINER_PATH, dirNode(PRIVATE_SDDL, [BASE]));
  set(BASE_PATH, dirNode(PRIVATE_SDDL, [OBJECT]));
  set(OBJECT_PATH, { ...dirNode(EMPTY_DACL, ['must-never-be-listed']), readdirError: 'EPERM' });
  const ids: WorldIds = { container: nodes.get(key(CONTAINER_PATH))!.identity, base: nodes.get(key(BASE_PATH))!.identity, object: nodes.get(key(OBJECT_PATH))!.identity };
  for (const c of ['D:\\', 'D:\\work', `D:\\work\\boardroom-${USER_NAME}`, `D:\\work\\boardroom-${USER_NAME}\\diagnostics-output`, `D:\\work\\boardroom-${USER_NAME}\\diagnostics-output\\native-s3`]) set(c, dirNode());
  set(EVIDENCE, dirNode(PRIVATE_SDDL, ['gate.json', 'ledger.jsonl', 'report.json', 'report.md', 'local-detail.json']));
  const report = reportObject();
  o.report?.(report);
  const gate = gateObject();
  o.gate?.(gate);
  const file = (text: string): FakeNode => ({ kind: 'file', identity: newId(), attr: { directory: false, reparsePoint: false }, sddl: null, text });
  set(P.join(EVIDENCE, 'gate.json'), file(`${JSON.stringify(gate)}\n`));
  set(P.join(EVIDENCE, 'ledger.jsonl'), file(ledgerText(ids, o.ledger)));
  set(P.join(EVIDENCE, 'report.json'), file(`${JSON.stringify(report, null, 2)}\n`));
  set(P.join(EVIDENCE, 'local-detail.json'), file('{"never":"read"}'));
  return { nodes, ids, env: { LOCALAPPDATA: LOCAL, USERPROFILE: `C:\\Users\\${USER_NAME}`, TEMP: `${LOCAL}\\Temp` }, known: LOCAL, token: { ...TOKEN }, calls: [], accessed: new Set(), realpathAlias: new Set(), probeMissing: new Set() };
}

export function node(w: World, p: string): FakeNode {
  const n = w.nodes.get(key(p));
  if (n === undefined) throw new Error(`test world has no node ${p}`);
  return n;
}

function errno(code: string, msg: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${msg}`), { code });
}

/** The world's ports, wrapped so that every property lookup is recorded. */
export function portsOf(w: World): RecoveryPorts {
  const find = (op: string, p: string): FakeNode | undefined => {
    w.calls.push({ op, path: p });
    if (!/^[A-Za-z]:\\/.test(p)) throw errno('ESIMLEAK', `not a simulated Windows path (${op})`);
    return w.nodes.get(key(p));
  };
  const lstatOf = (p: string): StatFact => {
    const n = find('lstat', p);
    if (n === undefined) throw errno('ENOENT', `no such file ${p}`);
    if (n.lstatError !== undefined) throw errno(n.lstatError, `simulated ${p}`);
    n.lstats = (n.lstats ?? 0) + 1;
    const id = n.replacedAfter !== undefined && n.lstats >= n.replacedAfter.lstats ? n.replacedAfter.identity : n.identity;
    return { kind: n.kind, identity: id };
  };
  const ports: RecoveryPorts = {
    platform: 'win32',
    env: (name) => {
      w.calls.push({ op: 'env', path: name });
      return Object.entries(w.env).find(([k]) => k.toUpperCase() === name.toUpperCase())?.[1];
    },
    knownLocal: async () => {
      w.calls.push({ op: 'knownLocal', path: '' });
      return w.known;
    },
    lstat: lstatOf,
    realpath: (p) => {
      const n = find('realpath', p);
      if (n === undefined) throw errno('ENOENT', `no such file ${p}`);
      return w.realpathAlias.has(key(p)) ? `C:\\Elsewhere\\${P.basename(p)}` : p;
    },
    attributes: async (paths) => {
      if (w.probeThrows !== undefined) throw new Error(w.probeThrows);
      return paths.map((p) => {
        const n = find('attributes', p);
        return n === undefined || w.probeMissing.has(key(p)) ? null : n.attr;
      });
    },
    security: async (paths): Promise<(SecurityFact | null)[]> =>
      paths.map((p) => {
        const n = find('security', p);
        if (n === undefined || w.probeMissing.has(key(p))) return null;
        return { sddl: n.sddl, token: w.securityToken === undefined ? w.token : w.securityToken };
      }),
    token: async () => {
      w.calls.push({ op: 'token', path: '' });
      return w.token;
    },
    readdir: (p) => {
      const n = find('readdir', p);
      if (n === undefined) throw errno('ENOENT', `no such folder ${p}`);
      if (n.readdirError !== undefined) throw errno(n.readdirError, `simulated ${p}`);
      return [...(n.children ?? [])];
    },
    readFile: (p, max) => {
      const n = find('readFile', p);
      if (n === undefined || n.text === undefined) throw errno('ENOENT', `no such file ${p}`);
      if (Buffer.byteLength(n.text) > max) throw errno('EFBIG', 'too large');
      return n.text;
    },
  };
  return new Proxy(ports, {
    get(target, prop, recv) {
      if (typeof prop === 'string') w.accessed.add(prop);
      return Reflect.get(target, prop, recv);
    },
  });
}

/** Calls of one operation on one path (case-insensitive). */
export function callsOn(w: World, op: string, p: string): number {
  return w.calls.filter((c) => c.op === op && key(c.path) === key(p)).length;
}

/** Every call made on a path at or beneath `p`. */
export function touchedBeneath(w: World, p: string): Call[] {
  const k = key(p);
  return w.calls.filter((c) => /^[A-Za-z]:\\/.test(c.path) && (key(c.path) === k || key(c.path).startsWith(`${k}\\`)));
}
