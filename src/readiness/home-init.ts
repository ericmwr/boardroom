/**
 * Creation of one dedicated provider home (Assignment 010A; ADR-005, E-11;
 * resolves A-020-01). Used only by `npm run readiness -- --init`.
 *
 *   previewHomeInit   read-only: one observation and what is still missing.
 *   applyHomeInit     creates what is missing, one object at a time, under
 *                     the writer lock that work-root creation also uses.
 *
 * What it creates, below the existing %LOCALAPPDATA%\Boardroom folder only:
 *   provider-homes.jsonl      the creation record (home-record.ts)
 *   providers\                the providers root
 *   providers\<provider>\     one home per run; other providers stay absent
 *   the marker and the reviewed template file of that provider
 *
 * Every write is preceded by a complete fresh observation (observe): one new
 * probe run, then Node's own detection root to leaf (FsGuard), contract J on
 * the chain, contract A on the Boardroom folder, and for every object already
 * created its type, recorded identity, exact inherited access list, exact
 * entries and content. A line in the creation record is such a write too
 * (A-046-01): the object just created is verified by a complete observation,
 * as the one object awaiting its line, before that line is appended. So every
 * object is verified before it is recorded and before the next one is
 * created, and the last one before success is reported.
 *
 * The Boardroom folder is a precondition: it is never created, adopted or
 * repaired here (an ordinary mkdir would inherit foreign read rights and make
 * it unusable for good; ADR-008). An object the record does not name is not
 * Boardroom's, whatever its name, content or permissions. The first doubt
 * throws a HomeInitRefusal with a fixed code and stops the run. Nothing is
 * ever overwritten, adopted, repaired, renamed or removed, no permission is
 * changed, no process is started except the read-only probe, and no personal
 * provider location is opened: all content comes from templates.ts.
 *
 * Remaining limit: Windows offers Node no way to hold a folder while a child
 * is created in it. A change between an observation and the creation that
 * follows it is therefore not prevented but found by the next observation.
 * The private access lists leave that window only to the user's own programs,
 * SYSTEM and Administrators, which are trusted (ADR-008).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileIdentityFromStats, type IdentityStats } from '../workroot/file-identity.ts';
import { type JournalLocation, productionJournalLocation } from '../workroot/journal-location.ts';
import { type FileIdentity, identityEquals, sha256Hex } from '../workroot/journal-schema.ts';
import { acquireBounded, type LockProvider, productionWriterLock } from '../workroot/writer-lock.ts';
import type { EnvView } from './env-access.ts';
import { buildProbeTree, FsGuard, NATIVE_VERIFIED_BYTES_IO, type ProbeTarget, readVerifiedBytes } from './fs-guard.ts';
import { createdLine, type CreatedObject, HOME_RECORD_FILE, homeObjects, type HomeObject, type HomeRecord, MAX_HOME_RECORD_BYTES, parseHomeRecord, PROVIDERS_OBJECT, startLine } from './home-record.ts';
import { enclosingGitTree, providersRootLocation } from './homes.ts';
import { evaluateInheritedFile } from './inherited-file.ts';
import { evaluateContractJ } from './journal-evidence.ts';
import type { MetadataProbe } from './metadata-probe.ts';
import { evaluateContractA, evaluateInheritedContract, type TokenInfo } from './sddl.ts';
import { HOME_MARKER_FILE, markerContent, TEMPLATES } from './templates.ts';
import { READINESS_PROVIDERS, type ReadinessProvider } from './types.ts';

/** Every reason to stop, with the sentence the operator sees. No text holds a path, a name found on disk or a SID. */
export const HOME_INIT_REFUSALS = {
  'windows-only': 'Provider homes are initialized on Windows only.',
  'location-refused': 'The providers location is not usable (LOCALAPPDATA or USERPROFILE missing, outside the profile, inside a repository or inside a personal provider folder).',
  'probe-unavailable': 'The read-only Windows check of attributes and permissions gave no usable answer.',
  'session-unknown': 'The current session could not be read, so nothing is assumed.',
  'session-elevated': 'This window is elevated ("Run as administrator"). Use a normal window.',
  'chain-refused': 'The folders down to the Boardroom folder, or its state folder and journal, do not pass their permission and link checks.',
  'app-folder-missing': 'The private Boardroom folder does not exist. It is created only by the work-root creation (npm run workroot), never here.',
  'app-folder-not-private': 'The Boardroom folder does not have exactly the private, inheritable permissions Boardroom creates. It is not used and not repaired.',
  'path-not-final': 'The Boardroom folder is reached through a short name, link or substituted drive.',
  'chain-changed': 'A folder above the provider homes was replaced during this run.',
  'app-folder-changed': 'The entries of the Boardroom folder changed during this run.',
  'reparse-point': 'It is a link, junction or other reparse point. Boardroom never follows one.',
  'wrong-type': 'It is not the plain folder or regular file it should be.',
  unverified: 'It could not be verified by both checks (attributes and lstat), or could not be read.',
  'permissions-unknown': 'Its permissions could not be established.',
  'permissions-differ': 'Its permissions are not exactly the ones inherited from the private Boardroom folder. They are not repaired.',
  'record-damaged': 'The creation record is incomplete, damaged or not in the form Boardroom writes. It is left exactly as it is.',
  'record-changed': 'The creation record changed during this run.',
  'record-other-folder': 'The creation record belongs to another Boardroom folder.',
  'not-recorded': 'It exists, but the creation record does not show that Boardroom created it. It is never adopted.',
  'recorded-missing': 'The creation record names it, but it no longer exists. It is not created again.',
  'identity-changed': 'It is not the object the creation record names: it was replaced.',
  'content-changed': 'Its content is not the reviewed Boardroom content.',
  'unexpected-entry': 'It holds an entry Boardroom did not create.',
  'writer-active': 'Another Boardroom initialization or work-root creation is running.',
  'writer-lock-unavailable': 'It could not be established that no other Boardroom initialization is running.',
  'source-changed': 'The source changed after it was confirmed.',
  'appeared-before-creation': 'It appeared just before Boardroom would have created it. It was not adopted or overwritten.',
  'create-failed': 'It could not be created completely. What exists of it stays as it is.',
  'record-write-failed': 'The object was created, but the creation record could not be written completely.',
} as const;

export type HomeInitCode = keyof typeof HOME_INIT_REFUSALS;

export class HomeInitRefusal extends Error {
  readonly code: HomeInitCode;
  /** The Boardroom object concerned, by its fixed label. */
  readonly where: string;
  /** A fixed or numeric detail (an error code, a contract J sentence, a count), or null. */
  readonly detail: string | null;
  constructor(code: HomeInitCode, where: string, detail: string | null = null) {
    super(`${where}: ${code}`);
    this.code = code;
    this.where = where;
    this.detail = detail;
  }
}

const APP = 'Boardroom folder';
const RECORD = 'creation record';
/** Everything Boardroom ever puts directly into its folder ('state' holds the work-root journal; projects: src/projects/storage.ts, 016C). */
const APP_ENTRIES: readonly string[] = ['state', PROVIDERS_OBJECT, HOME_RECORD_FILE, 'projects', 'projects.jsonl'];

/** The only writes. Each returns facts of the object it created or wrote, from its own descriptor where there is one. */
export interface HomeWriteIo {
  mkdir(p: string): void;
  /** Exclusive create, complete write and flush. */
  createFile(p: string, bytes: Uint8Array): fs.BigIntStats;
  /** Appends and flushes; `check` sees the opened file before the first byte. */
  append(p: string, bytes: Uint8Array, check: (opened: fs.BigIntStats) => void): void;
}

function writeAll(fd: number, bytes: Uint8Array): void {
  let off = 0;
  while (off < bytes.length) {
    const n = fs.writeSync(fd, bytes, off, bytes.length - off);
    if (n <= 0) throw Object.assign(new Error('short write'), { code: 'SHORT_WRITE' });
    off += n;
  }
  fs.fsyncSync(fd);
}

const C = fs.constants;
const NOFOLLOW = C.O_NOFOLLOW ?? 0;

export const NODE_HOME_WRITE_IO: HomeWriteIo = {
  mkdir: (p) => fs.mkdirSync(p), // never recursive
  createFile: (p, bytes) => {
    const fd = fs.openSync(p, C.O_WRONLY | C.O_CREAT | C.O_EXCL | NOFOLLOW, 0o600);
    try {
      writeAll(fd, bytes);
      return fs.fstatSync(fd, { bigint: true });
    } finally {
      fs.closeSync(fd);
    }
  },
  append: (p, bytes, check) => {
    const fd = fs.openSync(p, C.O_WRONLY | C.O_APPEND | NOFOLLOW);
    try {
      check(fs.fstatSync(fd, { bigint: true }));
      writeAll(fd, bytes);
    } finally {
      fs.closeSync(fd);
    }
  },
};

export type HomeInitPoint = 'observed' | 'created' | 'verified' | 'recorded';

/** Test only: confined fixtures. The command's own entry point never supplies any of these. */
export interface HomeInitHooks {
  write?: HomeWriteIo;
  lock?: (userSidDigest: string) => LockProvider;
  realpath?: (p: string) => string;
  sleep?: (ms: number) => Promise<void>;
  /** Called around every creation: after its observation, after the creation, after the check before its record line, after that line. */
  checkpoint?: (point: HomeInitPoint, object: string) => void;
}

export interface HomeInitInputs {
  provider: ReadinessProvider;
  platform: NodeJS.Platform;
  env: EnvView;
  homeDir: string;
  repoRoot: string;
  probe: MetadataProbe;
}

export interface HomeInitStep {
  object: string;
  type: 'directory' | 'file';
  action: 'create' | 'keep';
  /** Files whose content is fixed by the reviewed templates. */
  bytes: number | null;
  /** First 16 characters of the content's SHA-256. */
  contentHash: string | null;
}

export interface HomeInitPreview {
  provider: ReadinessProvider;
  /** CAN_CONTINUE: some objects exist, each proven, valid and unchanged. */
  state: 'CAN_INITIALIZE' | 'CAN_CONTINUE' | 'ALREADY_INITIALIZED' | 'REFUSED';
  steps: HomeInitStep[];
  refusal: HomeInitRefusal | null;
}

export type HomeInitOutcome =
  | { started: false; preview: HomeInitPreview }
  | { started: true; preview: HomeInitPreview; created: string[]; refusal: HomeInitRefusal | null };

/** The fixed content of a home file, from the reviewed templates only. */
function contentOf(key: string): Buffer {
  const [provider, file] = key.split('/') as [ReadinessProvider, string];
  return Buffer.from(file === HOME_MARKER_FILE ? markerContent(provider) : TEMPLATES[provider].find((t) => t.fileName === file)!.content, 'utf8');
}

/** One verified state of the world. */
interface Observation {
  loc: JournalLocation;
  token: TokenInfo;
  /** Identities from the drive root to the Boardroom folder, root first. */
  chain: FileIdentity[];
  appEntries: string[];
  record: { bytes: Uint8Array; identity: FileIdentity; content: HomeRecord } | null;
  missing: HomeObject[];
}

const appOf = (loc: JournalLocation): string => loc.folders[0]!;
const pathOf = (loc: JournalLocation, key: string): string => path.join(appOf(loc), ...(key === PROVIDERS_OBJECT ? [key] : [PROVIDERS_OBJECT, ...key.split('/')]));
const recordPath = (loc: JournalLocation): string => path.join(appOf(loc), HOME_RECORD_FILE);

function identityOf(p: string, where: string): FileIdentity {
  try {
    return fileIdentityFromStats(fs.lstatSync(p, { bigint: true }));
  } catch {
    throw new HomeInitRefusal('unverified', where);
  }
}

function listOf(p: string, where: string): string[] {
  try {
    return fs.readdirSync(p).sort();
  } catch {
    throw new HomeInitRefusal('unverified', where);
  }
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The location, by its text only. */
function locate(i: HomeInitInputs): JournalLocation {
  if (i.platform !== 'win32') throw new HomeInitRefusal('windows-only', APP);
  const l = productionJournalLocation(i.platform, (n) => i.env.get(n), i.homeDir);
  if (!l.ok) throw new HomeInitRefusal('location-refused', APP);
  const r = providersRootLocation({ platform: i.platform, env: i.env, homeDir: i.homeDir, repoRoot: i.repoRoot });
  // The homes live in the folder the journal location names; two derivations that disagree are refused.
  if (r.refusal !== null || r.root !== pathOf(l.location, PROVIDERS_OBJECT)) throw new HomeInitRefusal('location-refused', APP);
  return l.location;
}

/** Type and reparse-point verdict of one object. 'absent' only when both detections agree. */
function plain(guard: FsGuard, p: string, type: 'directory' | 'file', where: string): 'present' | 'absent' {
  const v = type === 'directory' ? guard.dir(p) : guard.leaf(p);
  if (v.state === 'absent') return 'absent';
  if (v.state === type) return 'present';
  if (v.state === 'link' || v.state === 'reparse-point') throw new HomeInitRefusal('reparse-point', where);
  if (v.state === 'not-a-directory' || v.state === 'directory') throw new HomeInitRefusal('wrong-type', where);
  throw new HomeInitRefusal('unverified', where);
}

/** The exact inherited form: contract C for a folder, its file form for a file. */
function requireInherited(guard: FsGuard, p: string, type: 'directory' | 'file', token: TokenInfo, where: string): void {
  const sddl = (type === 'directory' ? guard.dir(p) : guard.leaf(p)).probe?.sddl ?? null;
  const verdict = type === 'directory' ? evaluateInheritedContract('C', sddl, { token }).outcome : evaluateInheritedFile(sddl, { token });
  if (verdict === 'MET') return;
  throw new HomeInitRefusal(verdict === 'NOT_MET' ? 'permissions-differ' : 'permissions-unknown', where);
}

/** Bytes and identity of a file that passed both detections, from one opened, single-link, unchanged file. */
function readPlain(guard: FsGuard, p: string, max: number, where: string): { bytes: Uint8Array; identity: FileIdentity } {
  const r = readVerifiedBytes(guard, p, max, NATIVE_VERIFIED_BYTES_IO, { singleLink: true });
  if (r.bytes === null || r.stats === null) throw new HomeInitRefusal('unverified', where, r.reason);
  return { bytes: r.bytes, identity: fileIdentityFromStats(r.stats as IdentityStats) };
}

/**
 * One complete fresh observation. Returns only when everything that exists is
 * proven, valid and unchanged; otherwise throws the first refusal. Reads only.
 *
 * `pending`: the one object this run has just created and not yet recorded.
 * It passes only as exactly that object (key, identity, content) under the
 * same rules as a recorded one; every other unrecorded object stays refused.
 */
async function observe(i: HomeInitInputs, h: HomeInitHooks, pending: CreatedObject | null = null): Promise<Observation> {
  const loc = locate(i);
  const app = appOf(loc);
  const base = { api: loc.api, caseInsensitive: loc.caseInsensitive };
  const targets: ProbeTarget[] = [
    { ...base, path: loc.file, acl: 'chain', fileAcl: true },
    { ...base, path: recordPath(loc), acl: 'none', fileAcl: true },
    ...READINESS_PROVIDERS.flatMap(homeObjects).map((o): ProbeTarget => ({ ...base, path: pathOf(loc, o.key), acl: o.type === 'directory' ? 'leaf' : 'none', ...(o.type === 'file' ? { fileAcl: true } : {}) })),
  ];
  const nodes = buildProbeTree(targets);
  const answer = i.probe.available ? ((await i.probe.probe([], { nodes, volumeRoot: null })).security ?? null) : null;
  if (answer === null) throw new HomeInitRefusal('probe-unavailable', APP);
  const token = answer.token;
  if (token === null) throw new HomeInitRefusal('session-unknown', APP);
  if (token.elevated) throw new HomeInitRefusal('session-elevated', APP);
  const guard = new FsGuard({ ...base, lstat: (p) => fs.lstatSync(p), probe: { nodes, result: answer } });

  // The chain, then the Boardroom folder itself.
  const j = evaluateContractJ(loc, guard, token);
  if (j.evidence.status !== 'holds') throw new HomeInitRefusal('chain-refused', APP, j.detail);
  if (plain(guard, app, 'directory', APP) === 'absent') throw new HomeInitRefusal('app-folder-missing', APP);
  if (evaluateContractA(guard.dir(app).probe?.sddl ?? null, { token }).outcome !== 'MET') throw new HomeInitRefusal('app-folder-not-private', APP);
  if (enclosingGitTree(app) !== null) throw new HomeInitRefusal('location-refused', APP);
  let real: string;
  try {
    real = (h.realpath ?? fs.realpathSync.native)(app);
  } catch {
    throw new HomeInitRefusal('unverified', APP);
  }
  if (real.toLowerCase() !== app.toLowerCase()) throw new HomeInitRefusal('path-not-final', APP);
  const appEntries = listOf(app, APP);
  const foreign = appEntries.filter((e) => !APP_ENTRIES.includes(e)).length;
  if (foreign > 0) throw new HomeInitRefusal('unexpected-entry', APP, `${foreign} not created by Boardroom`);
  const chain = loc.chain.slice(0, loc.chain.findIndex((c) => c.path === app) + 1).map((c) => identityOf(c.path, APP));

  // The creation record.
  let record: Observation['record'] = null;
  const rp = recordPath(loc);
  if (plain(guard, rp, 'file', RECORD) === 'present') {
    requireInherited(guard, rp, 'file', token, RECORD);
    const r = readPlain(guard, rp, MAX_HOME_RECORD_BYTES, RECORD);
    const content = parseHomeRecord(r.bytes);
    if (content === null) throw new HomeInitRefusal('record-damaged', RECORD);
    if (!identityEquals(content.appFolder, chain.at(-1)!)) throw new HomeInitRefusal('record-other-folder', RECORD);
    record = { ...r, content };
  }
  const created = new Map<string, CreatedObject>(record?.content.created);
  if (pending !== null) {
    if (record === null || created.has(pending.key)) throw new HomeInitRefusal('record-changed', RECORD);
    created.set(pending.key, pending);
  }

  // Type, provenance, identity and permissions, then (files) content.
  const check = (o: HomeObject): boolean => {
    const p = pathOf(loc, o.key);
    const present = plain(guard, p, o.type, o.key) === 'present';
    const known = created.get(o.key);
    if (!present && known === undefined) return false;
    if (!present) throw new HomeInitRefusal('recorded-missing', o.key);
    if (known === undefined) throw new HomeInitRefusal('not-recorded', o.key);
    if (o.type === 'directory') {
      if (!identityEquals(identityOf(p, o.key), known.identity)) throw new HomeInitRefusal('identity-changed', o.key);
      requireInherited(guard, p, o.type, token, o.key);
      return true;
    }
    const f = readPlain(guard, p, MAX_HOME_RECORD_BYTES, o.key);
    if (!identityEquals(f.identity, known.identity)) throw new HomeInitRefusal('identity-changed', o.key);
    requireInherited(guard, p, o.type, token, o.key);
    // Both the recorded and the actual content must be today's reviewed content.
    const reviewed = sha256Hex(contentOf(o.key));
    if (known.sha256 !== reviewed || sha256Hex(f.bytes) !== reviewed) throw new HomeInitRefusal('content-changed', o.key);
    return true;
  };
  const objects = homeObjects(i.provider);
  const missing: HomeObject[] = [];
  for (const o of objects) {
    if (!check(o)) missing.push(o);
    if (o.key !== PROVIDERS_OBJECT || missing.length > 0) continue;
    // Every home in providers\ must be a recorded one; the other providers' contents are not looked at.
    const others = READINESS_PROVIDERS.filter((x) => x !== i.provider).filter((x) => check({ key: x, type: 'directory' }));
    const extra = listOf(pathOf(loc, PROVIDERS_OBJECT), PROVIDERS_OBJECT).filter((e) => e !== i.provider && !(others as string[]).includes(e)).length;
    if (extra > 0) throw new HomeInitRefusal('unexpected-entry', PROVIDERS_OBJECT, `${extra} not created by Boardroom`);
  }
  // A home still being created holds only Boardroom's files. A complete one may also hold the provider's own (never named or read).
  if ((missing.length > 0 || pending !== null) && !missing.some((o) => o.type === 'directory')) {
    const own = objects.filter((o) => o.type === 'file').map((o) => o.key.split('/')[1]!);
    const extra = listOf(pathOf(loc, i.provider), i.provider).filter((e) => !own.includes(e)).length;
    if (extra > 0) throw new HomeInitRefusal('unexpected-entry', i.provider, `${extra} not created by Boardroom`);
  }
  return { loc, token, chain, appEntries, record, missing };
}

function previewOf(i: HomeInitInputs, o: Observation): HomeInitPreview {
  const step = (x: HomeObject): HomeInitStep => {
    const content = x.type === 'file' ? contentOf(x.key) : null;
    return { object: x.key, type: x.type, action: o.missing.some((m) => m.key === x.key) ? 'create' : 'keep', bytes: content?.length ?? null, contentHash: content === null ? null : sha256Hex(content).slice(0, 16) };
  };
  const steps: HomeInitStep[] = [{ object: HOME_RECORD_FILE, type: 'file', action: o.record === null ? 'create' : 'keep', bytes: null, contentHash: null }, ...homeObjects(i.provider).map(step)];
  return { provider: i.provider, state: o.missing.length === 0 ? 'ALREADY_INITIALIZED' : steps.some((s) => s.action === 'keep') ? 'CAN_CONTINUE' : 'CAN_INITIALIZE', steps, refusal: null };
}

/** Runs `f`; a refusal becomes a value, anything else keeps propagating. */
async function guarded<T>(f: () => Promise<T>): Promise<{ value: T; refusal: null } | { value: null; refusal: HomeInitRefusal }> {
  try {
    return { value: await f(), refusal: null };
  } catch (e) {
    if (e instanceof HomeInitRefusal) return { value: null, refusal: e };
    throw e;
  }
}

const lockFor = (i: HomeInitInputs, h: HomeInitHooks, o: Observation): LockProvider => (h.lock ?? ((d) => productionWriterLock(i.platform, d)))(sha256Hex(o.token.userSid));

/** Read-only. Any doubt gives REFUSED with its reason. */
export async function previewHomeInit(i: HomeInitInputs, h: HomeInitHooks = {}): Promise<HomeInitPreview> {
  return (await examine(i, h)).preview;
}

async function examine(i: HomeInitInputs, h: HomeInitHooks): Promise<{ preview: HomeInitPreview; seen: Observation | null }> {
  const r = await guarded(async () => {
    const o = await observe(i, h);
    const presence = await lockFor(i, h, o).probe();
    if (presence.kind !== 'none') throw new HomeInitRefusal(presence.kind === 'error' ? 'writer-lock-unavailable' : 'writer-active', APP);
    return o;
  });
  return r.refusal === null ? { preview: previewOf(i, r.value), seen: r.value } : { preview: { provider: i.provider, state: 'REFUSED', steps: [], refusal: r.refusal }, seen: null };
}

/**
 * Creates what is missing. `confirmSource` is asked once more, under the
 * lock and immediately before the first write. Every result is re-established
 * from fresh observations; the preview is only shown, never relied on.
 */
export async function applyHomeInit(i: HomeInitInputs, confirmSource: () => boolean, h: HomeInitHooks = {}): Promise<HomeInitOutcome> {
  const { preview, seen } = await examine(i, h);
  if (seen === null || preview.state === 'ALREADY_INITIALIZED') return { started: false, preview };
  const sleep = h.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const lock = await acquireBounded(lockFor(i, h, seen), sleep);
  if (lock.kind !== 'held') return { started: false, preview: { ...preview, state: 'REFUSED', refusal: new HomeInitRefusal(lock.kind === 'writer-busy' ? 'writer-active' : 'writer-lock-unavailable', APP) } };
  const created: string[] = [];
  try {
    const r = await guarded(() => create(i, h, seen, confirmSource, created));
    return { started: true, preview, created, refusal: r.refusal };
  } finally {
    await lock.release().catch(() => undefined); // the lock ends with this process in any case
  }
}

async function create(i: HomeInitInputs, h: HomeInitHooks, first: Observation, confirmSource: () => boolean, created: string[]): Promise<void> {
  const io = h.write ?? NODE_HOME_WRITE_IO;
  const at = h.checkpoint ?? (() => undefined);
  /** What the next observation must find, besides its own rules. */
  let entries = first.appEntries;
  let record: { bytes: Buffer; identity: FileIdentity } | null = first.record === null ? null : { bytes: Buffer.from(first.record.bytes), identity: first.record.identity };

  const next = async (pending: CreatedObject | null = null): Promise<Observation> => {
    const o = await observe(i, h, pending);
    if (o.chain.length !== first.chain.length || !o.chain.every((x, k) => identityEquals(x, first.chain[k]!))) throw new HomeInitRefusal('chain-changed', APP);
    if ((o.record === null) !== (record === null) || (o.record !== null && record !== null && (!identityEquals(o.record.identity, record.identity) || !record.bytes.equals(o.record.bytes)))) throw new HomeInitRefusal('record-changed', RECORD);
    if (!same(o.appEntries, entries)) throw new HomeInitRefusal('app-folder-changed', APP);
    return o;
  };
  const exclusive = <T>(where: string, f: () => T): T => {
    try {
      return f();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? 'error';
      throw new HomeInitRefusal(code === 'EEXIST' ? 'appeared-before-creation' : 'create-failed', where, code === 'EEXIST' ? null : code);
    }
  };
  const createFile = (p: string, bytes: Buffer, where: string): FileIdentity => {
    const st = exclusive(where, () => io.createFile(p, bytes));
    if (!st.isFile() || st.nlink !== 1n || st.size !== BigInt(bytes.length)) throw new HomeInitRefusal('create-failed', where, 'the new file is not complete');
    return fileIdentityFromStats(st);
  };

  let o = await next();
  if (!confirmSource()) throw new HomeInitRefusal('source-changed', APP);
  if (record === null) {
    at('observed', RECORD);
    const bytes = Buffer.from(startLine(o.chain.at(-1)!), 'utf8');
    record = { bytes, identity: createFile(recordPath(o.loc), bytes, RECORD) };
    entries = [...entries, HOME_RECORD_FILE].sort();
    created.push(HOME_RECORD_FILE);
    at('created', RECORD);
    o = await next();
  }
  while (o.missing.length > 0) {
    const x = o.missing[0]!;
    const p = pathOf(o.loc, x.key);
    at('observed', x.key);
    let made: CreatedObject;
    if (x.type === 'directory') {
      exclusive(x.key, () => io.mkdir(p));
      made = { ...x, identity: identityOf(p, x.key), sha256: null };
    } else {
      const bytes = contentOf(x.key);
      made = { ...x, identity: createFile(p, bytes, x.key), sha256: sha256Hex(bytes) };
    }
    created.push(x.key);
    if (x.key === PROVIDERS_OBJECT) entries = [...entries, PROVIDERS_OBJECT].sort();
    at('created', x.key);
    // The append is a write of its own: chain, record and the new object are checked afresh right before it.
    o = await next(made);
    at('verified', x.key);
    // Only a recorded object can ever be continued from.
    const line = Buffer.from(createdLine(o.record!.content.lines, made), 'utf8');
    const expected: { bytes: Buffer; identity: FileIdentity } = record;
    try {
      io.append(recordPath(o.loc), line, (st) => {
        if (!st.isFile() || st.nlink !== 1n || st.size !== BigInt(expected.bytes.length) || !identityEquals(fileIdentityFromStats(st), expected.identity)) throw Object.assign(new Error('changed'), { code: 'CHANGED' });
      });
    } catch (e) {
      throw new HomeInitRefusal('record-write-failed', x.key, (e as NodeJS.ErrnoException).code ?? 'error');
    }
    record = { bytes: Buffer.concat([expected.bytes, line]), identity: expected.identity };
    at('recorded', x.key);
    o = await next();
  }
}
