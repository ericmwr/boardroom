/**
 * Runtime work root: configuration and read-only validation (Assignment
 * 005B.2B, step S2; ADR-007 sections 3 to 7).
 *
 * The work root is configured only by --work-root. There is no default, no
 * environment variable and no configuration file (E-10, option A): absent
 * means NOT_CONFIGURED. A configured but invalid value is INVALID; nothing
 * falls back to another source.
 *
 * Validation order (ADR-007 section 4, rules V1 to V12; ordering corrected
 * in 005B.2C, Architect finding A-019-01):
 *   1. lexical rules V1 to V3 and separation V5, before any file-system call;
 *   2. one read-only Windows PowerShell probe per run (shared with
 *      executable metadata) walks the chain root to leaf: attributes first,
 *      access lists only for plain directories, and nothing beneath a node it
 *      could not establish as a plain directory (first V7 detection, V4
 *      volume, token);
 *   3. Node, component by component and only below components that passed
 *      both detections (fs-guard.ts): lstat of the component itself (second
 *      V7 detection, V9); then, only once the component itself passed, the
 *      presence-only name scan inside it (V8);
 *   4. only when every component passed both detections: V6 canonical path
 *      (realpath), G9 on the ancestors, and for an existing folder its
 *      identity, listing and contracts (V10 to V12). The marker's content is
 *      read only with trusted ownership evidence (A-019-02); otherwise its
 *      presence is reported and nothing inside is read.
 * On Windows, without a usable probe answer for a component, nothing beneath
 * it is inspected and the result is UNCERTAIN (fail closed).
 *
 * Nothing is created, changed, adopted or repaired. No work-root journal
 * exists before step S3, so an existing folder is EXISTS_NOT_OWNED or
 * FOREIGN and can never be OK on a real PC. Tests may supply synthetic
 * ownership evidence inside confined fixtures; production never does.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EnvView } from './env-access.ts';
import { FsGuard, NATIVE_VERIFIED_READ_IO, readVerifiedFile, type GuardVerdict, type ProbeNode, type ProbeTarget, type VerifiedReadIo } from './fs-guard.ts';
import { scanDirectory } from './isolation.ts';
import type { SecurityPathResult, SecurityProbeResult } from './metadata-probe.ts';
import {
  evaluateAncestorRights,
  evaluateContractA,
  evaluateInheritedContract,
  type ConfidentialityVerdict,
  type ContractResult,
  type EvaluationContext,
  type UsabilityVerdict,
} from './sddl.ts';
import type { AncestorFinding, MarkerState, RuleId, RuleResult, WorkRootAncestor, WorkRootReport, WorkRootRule, WorkRootStatus } from './types.ts';

export const WORK_ROOT_MARKER_FILE = 'boardroom-work-root.json';
export const ATTEMPTS_DIR_NAME = 'attempts';
/** V3 [Recommendation in the baseline, D-8]: leaves room below 260 characters for attempt folders and provider files. */
export const MAX_WORK_ROOT_LENGTH = 100;
const MARKER_READ_LIMIT = 64 * 1024;

export const WORK_ROOT_LIMITATIONS: readonly string[] = [
  'Access lists are read strictly, entry by entry. This is not a complete effective-access calculation: privileges (backup, restore, take ownership), group membership, integrity labels, central access policies (the SACL is not read) and grants outside the DACL are not evaluated (ADR-007 section 5.5).',
  'G9 does not cover the implicit rights of an ancestor\'s owner; ancestor owners are reported by class for review.',
  'No work-root journal exists before step S3: an existing folder cannot be proven Boardroom-created and is never adopted.',
  'Inspection is ordered root to leaf: the probe reads attributes before access lists and skips everything beneath a folder it cannot establish as a plain directory; Node then inspects a component only below components that passed both detections (A-019-01).',
  'The work-root marker\'s content is read only with trusted ownership evidence; before step S3 there is none, so only its presence is reported (A-019-02).',
];

// ---------------------------------------------------------------------------
// I/O (injectable for confined tests only)
// ---------------------------------------------------------------------------

/** Read-only file-system access used by the validation. Production uses NATIVE_WORK_ROOT_IO. */
export interface WorkRootIo extends VerifiedReadIo {
  lstat(p: string): fs.Stats;
  /** "dev:ino" of an existing directory that is not a link, or null. */
  identity(p: string): string | null;
  realpath(p: string): string;
  readdir(p: string): string[];
}

export const NATIVE_WORK_ROOT_IO: WorkRootIo = {
  lstat: (p) => fs.lstatSync(p),
  identity: (p) => {
    try {
      const st = fs.lstatSync(p, { bigint: true });
      return st.isSymbolicLink() || !st.isDirectory() ? null : `${st.dev}:${st.ino}`;
    } catch {
      return null;
    }
  },
  realpath: (p) => fs.realpathSync.native(p),
  readdir: (p) => fs.readdirSync(p),
  leafIdentity: NATIVE_VERIFIED_READ_IO.leafIdentity,
  openRead: NATIVE_VERIFIED_READ_IO.openRead,
};

/**
 * Evidence that Boardroom's own exclusive creation call created a folder.
 * The real source (the work-root journal, state R6) arrives with step S3.
 * Only confined test fixtures construct this, with kind 'synthetic-test-only'.
 */
export interface WorkRootOwnershipEvidence {
  readonly kind: 'synthetic-test-only';
  provesCreation(canonicalPath: string, identity: string | null): boolean;
}

// ---------------------------------------------------------------------------
// Lexical rules (V1 to V3) and separation (V5)
// ---------------------------------------------------------------------------

const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[0-9\u00b9\u00b2\u00b3]|LPT[0-9\u00b9\u00b2\u00b3]|CONIN\$|CONOUT\$)$/i;

export interface LexicalResult {
  ok: boolean;
  rule: RuleId | null;
  reason: string;
  /** The path split into its chain from the drive (or file-system) root down to the work root. */
  chain: string[];
}

function win32Chain(w: string): string[] {
  const drive = w.slice(0, 3);
  const segs = w.slice(3).split('\\');
  const out = [drive];
  let cur = drive;
  for (const s of segs) {
    cur = cur.endsWith('\\') ? `${cur}${s}` : `${cur}\\${s}`;
    out.push(cur);
  }
  return out;
}

function posixChain(w: string): string[] {
  const segs = w.slice(1).split('/');
  const out = ['/'];
  let cur = '';
  for (const s of segs) {
    cur = `${cur}/${s}`;
    out.push(cur);
  }
  return out;
}

/** V1 to V3 on the configured text. No file-system access. */
export function lexicalCheck(w: string, platform: NodeJS.Platform): LexicalResult {
  const fail = (rule: RuleId, reason: string): LexicalResult => ({ ok: false, rule, reason, chain: [] });
  if (typeof w !== 'string' || w.length === 0) return fail('V1', 'The work root is empty.');
  if (platform === 'win32') {
    if (/^[\\/]{2}/.test(w)) return fail('V1', 'UNC, device (\\\\?\\, \\\\.\\) and volume GUID paths are refused; use a drive-letter path such as X:\\Folder.');
    if (!/^[A-Za-z]:\\/.test(w)) return fail('V1', 'The work root must be an absolute drive-letter path (X:\\Folder).');
    if (w.includes('/')) return fail('V1', 'Use backslashes only; forward slashes are refused.');
    const rest = w.slice(3);
    if (rest.length === 0) return fail('V2', 'A drive root cannot be the work root.');
    for (const seg of rest.split('\\')) {
      if (seg.length === 0) return fail('V2', 'Empty path segment (doubled or trailing backslash).');
      if (seg === '.' || seg === '..') return fail('V2', '"." and ".." segments are refused.');
      if (/[. ]$/.test(seg)) return fail('V2', 'A path segment ends with a dot or a space.');
      if (seg.includes(':')) return fail('V2', 'A colon after the drive letter (alternate data stream) is refused.');
      if (/[*?"<>|\x00-\x1f]/.test(seg)) return fail('V2', 'Wildcard, quote, pipe, angle-bracket or control characters are refused.');
      const base = seg.split('.')[0]!.trimEnd();
      if (RESERVED.test(base)) return fail('V2', 'A reserved device name (CON, NUL, COM1, ...) is refused.');
    }
    if (w.length > MAX_WORK_ROOT_LENGTH) return fail('V3', `The work root is longer than ${MAX_WORK_ROOT_LENGTH} characters.`);
    return { ok: true, rule: null, reason: 'Lexical rules V1 to V3 passed.', chain: win32Chain(w) };
  }
  // Not the target platform (cloud runs): POSIX form only; Windows-specific rules cannot pass.
  if (!w.startsWith('/') || w.startsWith('//')) return fail('V1', 'The work root must be an absolute path.');
  const rest = w.slice(1);
  if (rest.length === 0) return fail('V2', 'The file-system root cannot be the work root.');
  for (const seg of rest.split('/')) {
    if (seg.length === 0) return fail('V2', 'Empty path segment (doubled or trailing slash).');
    if (seg === '.' || seg === '..') return fail('V2', '"." and ".." segments are refused.');
    if (/[\x00-\x1f]/.test(seg)) return fail('V2', 'Control characters are refused.');
  }
  if (w.length > MAX_WORK_ROOT_LENGTH) return fail('V3', `The work root is longer than ${MAX_WORK_ROOT_LENGTH} characters.`);
  return { ok: true, rule: null, reason: 'Lexical rules V1 to V3 passed.', chain: posixChain(w) };
}

function isDriveLetterPath(p: string): boolean {
  return /^[A-Za-z]:\\/.test(p);
}

/** Comparison form: case-folded on Windows, no trailing separator except at a root. */
function cmpForm(p: string, platform: NodeJS.Platform): string | null {
  if (platform === 'win32') {
    if (!isDriveLetterPath(p)) return null;
    const n = path.win32.normalize(p).toLowerCase();
    return n.length > 3 ? n.replace(/\\+$/, '') : n;
  }
  if (!p.startsWith('/')) return null;
  const n = path.posix.normalize(p);
  return n.length > 1 ? n.replace(/\/+$/, '') : n;
}

function within(child: string, parent: string, platform: NodeJS.Platform): boolean {
  const sep = platform === 'win32' ? '\\' : '/';
  if (child === parent) return true;
  return parent.endsWith(sep) ? child.startsWith(parent) : child.startsWith(parent + sep);
}

export interface SeparationInputs {
  platform: NodeJS.Platform;
  env: EnvView;
  profileDir: string;
  repoRoot: string;
  providersRoot: string | null;
  homePaths: readonly string[];
}

/** V5: not inside, and not containing, any protected or unrelated location. */
export function separationCheck(w: string, i: SeparationInputs): { result: RuleResult; reason: string } {
  const wf = cmpForm(w, i.platform);
  if (wf === null) return { result: 'FAIL', reason: 'The work root is not in a comparable absolute form.' };
  const win = i.platform === 'win32';
  const get = (n: string): string | undefined => {
    const v = i.env.get(n);
    return v !== undefined && v.length > 0 ? v : undefined;
  };
  const profile = win ? (get('USERPROFILE') ?? i.profileDir) : i.profileDir;
  const anchors: { label: string; path: string | undefined; required?: boolean }[] = [
    { label: 'the user profile', path: profile, required: true },
    { label: 'the Boardroom repository', path: i.repoRoot, required: true },
    { label: 'the providers root', path: i.providersRoot ?? undefined },
    ...i.homePaths.map((h) => ({ label: 'a dedicated provider home', path: h })),
    ...['.claude', '.claude.json', '.codex', '.grok', '.cursor', '.agents'].map((n) => ({ label: `a personal provider folder (~/${n})`, path: profile === undefined ? undefined : (win ? path.win32 : path.posix).join(profile, n) })),
  ];
  if (win) {
    const usersFolders = new Set<string>();
    if (profile !== undefined && isDriveLetterPath(profile)) usersFolders.add(path.win32.dirname(profile));
    const pub = get('PUBLIC');
    if (pub !== undefined && isDriveLetterPath(pub)) usersFolders.add(path.win32.dirname(pub));
    const sysDrive = get('SYSTEMDRIVE');
    if (sysDrive !== undefined && /^[A-Za-z]:$/.test(sysDrive)) usersFolders.add(`${sysDrive}\\Users`);
    for (const u of usersFolders) anchors.push({ label: 'the Users folder (all profiles and Public)', path: u });
    anchors.push(
      { label: '%LOCALAPPDATA%', path: get('LOCALAPPDATA'), required: true },
      { label: '%APPDATA%', path: get('APPDATA') },
      { label: '%TEMP%', path: get('TEMP') },
      { label: '%TMP%', path: get('TMP') },
      { label: '%windir%', path: get('WINDIR') },
      { label: '%SystemRoot%', path: get('SYSTEMROOT') },
      { label: '%ProgramFiles%', path: get('PROGRAMFILES') },
      { label: '%ProgramFiles(x86)%', path: get('PROGRAMFILES(X86)') },
      { label: '%ProgramW6432%', path: get('PROGRAMW6432') },
      { label: '%ProgramData%', path: get('PROGRAMDATA') },
    );
  }
  const missing: string[] = [];
  for (const a of anchors) {
    if (a.path === undefined) {
      if (a.required === true) missing.push(a.label);
      continue;
    }
    const af = cmpForm(a.path, i.platform);
    if (af === null) continue; // a different path form cannot contain or be contained (confined fixtures)
    if (within(wf, af, i.platform)) return { result: 'FAIL', reason: `The work root lies inside ${a.label}.` };
    if (within(af, wf, i.platform)) return { result: 'FAIL', reason: `The work root contains ${a.label}.` };
  }
  if (missing.length > 0) return { result: 'UNCERTAIN', reason: `Separation could not be checked: ${missing.join(', ')} unknown.` };
  return { result: 'PASS', reason: 'Outside the user profile, the Users folder, application data, temporary folders, the repository, the providers root, the homes, personal provider folders and system folders.' };
}

// ---------------------------------------------------------------------------
// Work-root marker (validated strictly; its final format is fixed with S3)
// ---------------------------------------------------------------------------

export const WORK_ROOT_MARKER_SCHEMA = 'boardroom-work-root';
export const WORK_ROOT_MARKER_VERSION = 1;
const WORK_ROOT_MARKER_KEYS = ['schema', 'version', 'rootId', 'createdBy', 'note'] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Strict validation of boardroom-work-root.json (proposal 6.1): schema, version, rootId (UUID), createdBy, note. */
export function validateWorkRootMarker(text: string | null): { state: MarkerState; reason: string } {
  if (text === null) return { state: 'malformed', reason: 'The marker is not a readable regular file of at most 64 KB.' };
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return { state: 'malformed', reason: 'The marker is not valid JSON.' };
  }
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return { state: 'malformed', reason: 'The marker is not a JSON object.' };
  const m = j as Record<string, unknown>;
  if (m.schema !== WORK_ROOT_MARKER_SCHEMA) return { state: 'malformed', reason: 'The marker schema identifier is missing or wrong.' };
  if (typeof m.version !== 'number' || !Number.isInteger(m.version)) return { state: 'malformed', reason: 'version is missing or not an integer.' };
  if (m.version !== WORK_ROOT_MARKER_VERSION) return { state: 'unsupported-version', reason: `Marker version ${m.version} is not supported (expected ${WORK_ROOT_MARKER_VERSION}).` };
  const unknown = Object.keys(m).filter((k) => !(WORK_ROOT_MARKER_KEYS as readonly string[]).includes(k));
  if (unknown.length > 0) return { state: 'malformed', reason: `The marker has ${unknown.length} unexpected field(s).` };
  if (typeof m.rootId !== 'string' || !UUID_RE.test(m.rootId)) return { state: 'malformed', reason: 'rootId is missing or not a lower-case UUID.' };
  for (const k of ['createdBy', 'note'] as const) {
    if (typeof m[k] !== 'string' || (m[k] as string).length === 0 || (m[k] as string).length > 200) return { state: 'malformed', reason: `Required field "${k}" is missing or not a non-empty string of at most 200 characters.` };
  }
  return { state: 'valid', reason: 'Valid work-root marker (an organizational safeguard, not proof of ownership).' };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface WorkRootInputs extends SeparationInputs {
  /** The --work-root value; undefined = NOT_CONFIGURED. */
  configured: string | undefined;
  /** Test hook (confined fixtures only). Production uses NATIVE_WORK_ROOT_IO. */
  io?: WorkRootIo;
  /** Test hook (confined fixtures only). Production has none before step S3. */
  ownershipEvidence?: WorkRootOwnershipEvidence;
}

/** What the single readiness probe must read for the work root (Windows only). */
export interface WorkRootProbeNeeds {
  /** The work root itself (its whole chain is walked root to leaf), attempts\\ and the marker file. */
  targets: ProbeTarget[];
  volumeRoot: string | null;
}

/** The probe tree that was sent and its answer (null when the probe was unavailable, failed or timed out). */
export interface ProbeAnswer {
  nodes: readonly ProbeNode[];
  result: SecurityProbeResult | null;
}

export interface WorkRootOutcome {
  report: WorkRootReport;
  /** Presence-only findings in the work root's ancestors (directories as labels, never full paths). */
  findings: AncestorFinding[];
  ancestorsInspected: number;
  /** True when every ancestor of the work root was scanned (the walk reached the work root). */
  ancestorsComplete: boolean;
}

export interface PreparedWorkRoot {
  /** null when the probe is not needed (not configured, refused before any file-system access, or not Windows). */
  needs: WorkRootProbeNeeds | null;
  /**
   * Completes the validation after the probe. On Windows a missing answer
   * (null) leaves every component unverified: nothing is inspected.
   */
  finish(probe: ProbeAnswer | null): WorkRootOutcome;
}

const RULE_IDS: readonly RuleId[] = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9', 'V10', 'V11', 'V12'];

class Rules {
  private readonly m = new Map<RuleId, WorkRootRule>();
  set(id: RuleId, result: RuleResult, detail: string): void {
    const prev = this.m.get(id);
    // A rule only ever gets worse: FAIL > UNCERTAIN > PASS; NOT_* are replaced.
    const rank = (r: RuleResult): number => (r === 'FAIL' ? 3 : r === 'UNCERTAIN' ? 2 : r === 'PASS' ? 1 : 0);
    if (prev !== undefined && rank(prev.result) > rank(result)) return;
    if (prev !== undefined && rank(prev.result) === rank(result) && result !== 'PASS') return;
    this.m.set(id, { id, result, detail });
  }
  get(id: RuleId): WorkRootRule | undefined {
    return this.m.get(id);
  }
  list(): WorkRootRule[] {
    return RULE_IDS.map((id) => this.m.get(id) ?? { id, result: 'NOT_EVALUATED' as const, detail: 'Not evaluated (an earlier result decided the status).' });
  }
  firstWith(result: RuleResult): WorkRootRule | undefined {
    return this.list().find((r) => r.result === result);
  }
}

function labelFor(depthAbove: number, platform: NodeJS.Platform): string {
  const sep = platform === 'win32' ? '\\' : '/';
  return depthAbove === 0 ? '<work-root>' : `<work-root>${`${sep}..`.repeat(depthAbove)}`;
}

function baseReport(configured: string | undefined): WorkRootReport {
  return {
    configured: configured !== undefined,
    path: configured ?? null,
    status: 'NOT_CONFIGURED',
    reason: '',
    rules: [],
    volume: { drive: null, driveType: null, driveFormat: null, basis: 'not-evaluated' },
    ancestors: [],
    exists: null,
    entryCount: null,
    marker: { state: 'not-inspected', reason: 'Not inspected.' },
    attempts: { state: 'not-inspected', contract: null },
    contractA: null,
    owner: 'NOT_EVALUATED',
    confidentiality: 'NOT_EVALUATED',
    usability: 'NOT_EVALUATED',
    elevated: null,
    ownershipEvidence: 'none',
    limitations: [...WORK_ROOT_LIMITATIONS],
  };
}


/**
 * Phase 1 (no file-system access): configuration, lexical and separation
 * rules. Returns what the probe must read and a function that completes the
 * validation once the probe has answered.
 */
export function prepareWorkRoot(i: WorkRootInputs): PreparedWorkRoot {
  const r = baseReport(i.configured);
  r.ownershipEvidence = i.ownershipEvidence !== undefined ? 'synthetic-test-only' : 'none';
  const rules = new Rules();
  const done = (status: WorkRootStatus, reason: string): PreparedWorkRoot => {
    const report: WorkRootReport = { ...r, status, reason, rules: rules.list() };
    return { needs: null, finish: () => ({ report, findings: [], ancestorsInspected: 0, ancestorsComplete: false }) };
  };

  if (i.configured === undefined) {
    return done('NOT_CONFIGURED', 'Runtime work root not configured (Option B); providers will not reach the top readiness level. There is no default location and no environment variable: configure one with --work-root.');
  }
  const w = i.configured;
  const lex = lexicalCheck(w, i.platform);
  if (!lex.ok) {
    rules.set(lex.rule!, 'FAIL', lex.reason);
    return done('INVALID', `${lex.rule}: ${lex.reason}`);
  }
  for (const id of ['V1', 'V2', 'V3'] as const) rules.set(id, 'PASS', 'Lexical rule passed.');
  const sep = separationCheck(w, i);
  rules.set('V5', sep.result, sep.reason);
  if (sep.result === 'FAIL') return done('INVALID', `V5: ${sep.reason}`);

  const win = i.platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const needs: WorkRootProbeNeeds | null = win
    ? {
        targets: [
          // Access lists of the whole chain (G9, contracts A and B); the marker: attributes only.
          { path: P.join(w, ATTEMPTS_DIR_NAME), api: P, caseInsensitive: true, acl: 'chain' },
          { path: P.join(w, WORK_ROOT_MARKER_FILE), api: P, caseInsensitive: true, acl: 'none' },
        ],
        volumeRoot: lex.chain[0]!,
      }
    : null;
  return { needs, finish: (probe) => evaluateWorkRoot({ i, r, rules, w, chain: lex.chain, probe }) };
}

interface EvaluateState {
  i: WorkRootInputs;
  r: WorkRootReport;
  rules: Rules;
  w: string;
  chain: string[];
  probe: ProbeAnswer | null;
}

function combineConfidentiality(vs: readonly ConfidentialityVerdict[]): ConfidentialityVerdict {
  if (vs.includes('NOT_PRIVATE')) return 'NOT_PRIVATE';
  if (vs.includes('UNCERTAIN')) return 'UNCERTAIN';
  if (vs.length === 0 || vs.every((v) => v === 'NOT_EVALUATED')) return 'NOT_EVALUATED';
  if (vs.includes('NOT_EVALUATED')) return 'UNCERTAIN';
  return 'PRIVATE';
}

function combineUsability(vs: readonly UsabilityVerdict[]): UsabilityVerdict {
  if (vs.includes('NOT_USABLE')) return 'NOT_USABLE';
  if (vs.includes('UNCERTAIN')) return 'UNCERTAIN';
  if (vs.length === 0 || vs.every((v) => v === 'NOT_EVALUATED')) return 'NOT_EVALUATED';
  if (vs.includes('NOT_EVALUATED')) return 'UNCERTAIN';
  return 'USABLE';
}

/** The guard for a run: the probe tree and answer on Windows (no answer = every component unverified), lstat alone elsewhere. */
export function workRootGuard(platform: NodeJS.Platform, io: Pick<WorkRootIo, 'lstat'>, probe: ProbeAnswer | null): FsGuard {
  const win = platform === 'win32';
  return new FsGuard({ api: win ? path.win32 : path.posix, caseInsensitive: win, lstat: (p) => io.lstat(p), ...(win ? { probe: probe ?? { nodes: [], result: null } } : {}) });
}

function evaluateWorkRoot(s: EvaluateState): WorkRootOutcome {
  const { i, r, rules, w, chain } = s;
  const io = i.io ?? NATIVE_WORK_ROOT_IO;
  const win = i.platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const guard = workRootGuard(i.platform, io, s.probe);
  const sec: SecurityProbeResult | null = win ? (s.probe?.result ?? null) : null;
  const ctx: EvaluationContext = { token: sec?.token ?? null };
  r.elevated = sec?.token?.elevated ?? null;

  // V4: the volume (probe, Windows only).
  if (!win) rules.set('V4', 'UNCERTAIN', `Volume type and format are checked on Windows only (platform ${i.platform}).`);
  else if (sec === null) rules.set('V4', 'UNCERTAIN', 'Volume not read: the probe was unavailable, failed or timed out.');
  else if (sec.volume === null) rules.set('V4', 'UNCERTAIN', 'The volume type and format could not be read.');
  else {
    r.volume = { drive: chain[0]!.slice(0, 2), driveType: sec.volume.driveType, driveFormat: sec.volume.driveFormat, basis: 'probe' };
    if (sec.volume.driveType !== 'Fixed') rules.set('V4', sec.volume.driveType === 'Unknown' ? 'UNCERTAIN' : 'FAIL', `The drive is ${sec.volume.driveType}, not a local fixed drive.`);
    else if (sec.volume.driveFormat === null) rules.set('V4', 'UNCERTAIN', 'The file-system format could not be read.');
    else if (sec.volume.driveFormat !== 'NTFS') rules.set('V4', 'FAIL', `The drive is formatted ${sec.volume.driveFormat}, not NTFS.`);
    else rules.set('V4', 'PASS', 'Local fixed drive formatted NTFS.');
  }

  // Root-to-leaf walk. Each component's own metadata only after its parent
  // passed both detections; the name scan inside it only after it passed.
  const findings: AncestorFinding[] = [];
  const passed: { entry: WorkRootAncestor; probe: SecurityPathResult | null }[] = []; // drive root first
  let inspected = 0;
  let wExists: boolean | null = null;
  let wVerdict: GuardVerdict | null = null;
  let reachedW = false;
  let missingBelow = false; // the walk stopped at a missing folder: every existing ancestor was scanned
  const depthOf = (idx: number): number => chain.length - 1 - idx;
  const detected = (v: GuardVerdict): string => (v.state === 'link' ? 'a symbolic link or junction (lstat); Boardroom does not follow links' : 'a reparse point (the probe reports the ReparsePoint attribute, which lstat did not report); nothing beneath it was inspected');
  for (let idx = 0; idx < chain.length; idx++) {
    const c = chain[idx]!;
    const isW = idx === chain.length - 1;
    const v = guard.dir(c);
    if (isW) {
      reachedW = true;
      wVerdict = v;
      if (v.state === 'directory') wExists = true;
      else if (v.state === 'absent') wExists = false;
      else if (v.state === 'link' || v.state === 'reparse-point') rules.set('V7', 'FAIL', `The work root is ${detected(v)}.`);
      else if (v.state === 'not-a-directory') rules.set('V7', 'FAIL', 'A file exists where the work root should be.');
      else rules.set('V7', 'UNCERTAIN', `The work root could not be verified: ${v.reason}`);
      break;
    }
    const label = labelFor(depthOf(idx), i.platform);
    if (v.state === 'directory') {
      const entry: WorkRootAncestor = { label, driveRoot: idx === 0, nodeLink: false, reparse: guard.usesProbe ? 'none' : 'unknown', rights: 'NOT_EVALUATED', owner: null, findings: [] };
      passed.push({ entry, probe: v.probe });
      // Presence-only name scan (V8) inside a component that passed. Outside the profile every listed name is contamination.
      inspected += 1;
      findings.push(
        ...scanDirectory(c, { platform: i.platform, profileDir: i.profileDir, lstat: (x) => io.lstat(x) }).map((f): AncestorFinding => ({
          ...f,
          directory: label,
          classification: f.classification === 'personal-home' ? 'contamination' : f.classification,
          note: f.classification === 'personal-home' ? 'A provider folder above the work root (outside the user profile, so it is contamination, not a personal home).' : f.note,
        })),
      );
      continue;
    }
    if (v.state === 'absent') missingBelow = true;
    if (v.state === 'absent') rules.set('V9', 'FAIL', idx === chain.length - 2 ? 'The parent folder of the work root does not exist (at most one level may be missing).' : 'More than one level of the work root path is missing.');
    else if (v.state === 'link' || v.state === 'reparse-point') {
      rules.set('V7', 'FAIL', `An ancestor of the work root is ${detected(v)}.`);
      passed.push({ entry: { label, driveRoot: idx === 0, nodeLink: v.state === 'link', reparse: v.probe?.error === 'reparse-point' ? 'reparse-point' : 'unknown', rights: 'NOT_EVALUATED', owner: null, findings: [v.state === 'link' ? 'Link or junction (lstat).' : 'ReparsePoint attribute (probe).'] }, probe: null });
    } else if (v.state === 'not-a-directory') rules.set('V7', 'FAIL', 'An ancestor of the work root is not a directory.');
    else rules.set('V7', 'UNCERTAIN', `${idx === 0 ? 'The drive root' : 'An ancestor'} could not be verified, so nothing beneath it was inspected: ${v.reason}`);
    break;
  }

  // attempts\ (only once the work root itself passed).
  let attemptsState: WorkRootReport['attempts']['state'] = 'not-inspected';
  let attemptsVerdict: GuardVerdict | null = null;
  if (wExists === true) {
    attemptsVerdict = guard.dir(P.join(w, ATTEMPTS_DIR_NAME));
    const st = attemptsVerdict.state;
    attemptsState = st === 'directory' ? 'directory' : st === 'absent' ? 'absent' : st === 'link' ? 'link' : st === 'reparse-point' ? 'reparse-point' : st === 'not-a-directory' ? 'not-a-directory' : 'not-inspected';
    if (st === 'link' || st === 'reparse-point') rules.set('V7', 'FAIL', `attempts\\ is ${detected(attemptsVerdict)}.`);
    else if (attemptsState === 'not-inspected') rules.set('V7', 'UNCERTAIN', `attempts\\ could not be verified: ${attemptsVerdict.reason}`);
  }

  if (wExists !== null && rules.get('V9') === undefined) rules.set('V9', 'PASS', wExists === false ? 'The work root is absent; its parent exists.' : 'Every folder of the path exists.');
  const contamination = findings.filter((f) => f.classification === 'contamination');
  const inaccessible = findings.filter((f) => f.classification === 'inaccessible');
  if (contamination.length > 0) rules.set('V8', 'FAIL', `Instruction or configuration names above the work root: ${[...new Set(contamination.map((c) => c.name))].join(', ')}${contamination.some((c) => c.name === '.git') ? ' (inside a Git work tree)' : ''}.`);
  else if (inaccessible.length > 0) rules.set('V8', 'UNCERTAIN', `${inaccessible.length} name check(s) above the work root could not be completed.`);
  else if (reachedW) rules.set('V8', 'PASS', 'No listed instruction or configuration name in any ancestor; not inside a Git work tree.');
  r.ancestors = passed.map((x) => x.entry).reverse();
  r.exists = wExists;
  r.attempts = { state: attemptsState, contract: null };

  const walkFailed = rules.list().some((x) => x.result === 'FAIL' && ['V7', 'V8', 'V9'].includes(x.id));
  if (walkFailed) {
    r.rules = rules.list();
    const first = rules.firstWith('FAIL')!;
    return { report: { ...r, status: 'INVALID', reason: `${first.id}: ${first.detail}` }, findings, ancestorsInspected: inspected, ancestorsComplete: reachedW || missingBelow };
  }

  // Both detections cleared every component (Windows only).
  const chainVerified = win && sec !== null && reachedW && wExists !== null && (wExists === false || attemptsState !== 'not-inspected');
  if (!win) {
    rules.set('V7', 'UNCERTAIN', 'The ReparsePoint attribute (second detection) is read on Windows only.');
    rules.set('V6', 'NOT_EVALUATED', 'Canonical-path comparison runs only after both reparse-point detections.');
  } else if (chainVerified) {
    rules.set('V7', 'PASS', 'No link, junction or other reparse point in the chain (the ReparsePoint attribute and lstat, root to leaf).');
  } else {
    rules.set('V6', 'NOT_EVALUATED', 'Not evaluated: realpath would resolve through a component that was not verified.');
  }

  // V6 and G9 only once both detections cleared the whole chain.
  const verdictsC: ConfidentialityVerdict[] = [];
  const verdictsU: UsabilityVerdict[] = [];
  let g9Fail: string | null = null;
  let g9Uncertain: string | null = null;
  if (chainVerified) {
    const nearest = wExists === true ? w : P.dirname(w);
    try {
      const real = io.realpath(nearest);
      const same = win ? real.toLowerCase() === nearest.toLowerCase() : real === nearest;
      rules.set('V6', same ? 'PASS' : 'FAIL', same ? 'The real path equals the lexical path.' : 'The real path differs from the lexical path (short name, subst drive or link).');
    } catch (e) {
      rules.set('V6', 'UNCERTAIN', `The real path could not be determined (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
    }
    for (const a of passed) {
      const g = evaluateAncestorRights(a.probe?.sddl ?? null, ctx);
      a.entry.rights = g.verdict;
      a.entry.owner = g.owner;
      a.entry.findings = g.findings;
      if (g.verdict === 'FAIL' && g9Fail === null) g9Fail = `${a.entry.label}: ${g.findings.find((f) => f.startsWith('G9')) ?? 'G9 failed'}`;
      if (g.verdict === 'UNCERTAIN' && g9Uncertain === null) g9Uncertain = `${a.entry.label}: ${g.findings[0] ?? 'not evaluated'}`;
      verdictsC.push(g.verdict === 'PASS' ? 'PRIVATE' : g.verdict === 'FAIL' ? 'NOT_PRIVATE' : 'UNCERTAIN');
    }
  }

  // Existing work root: identity, listing and contracts only when verified; never adopted (V10 to V12).
  let existence: WorkRootStatus | null = null;
  let existenceReason = '';
  if (wExists === true) {
    let proves = false;
    let entries: string[] | null = null;
    if (chainVerified) {
      const identity = io.identity(w);
      proves = i.ownershipEvidence !== undefined && i.ownershipEvidence.provesCreation(cmpForm(w, i.platform) ?? w, identity);
      try {
        entries = io.readdir(w);
      } catch {
        entries = null;
      }
      r.entryCount = entries === null ? null : entries.length;
      r.marker = markerFor(entries, proves, guard, P.join(w, WORK_ROOT_MARKER_FILE), io);
      r.contractA = evaluateContractA(wVerdict?.probe?.sddl ?? null, ctx);
      if (attemptsState === 'directory') r.attempts = { state: 'directory', contract: evaluateInheritedContract('B', attemptsVerdict?.probe?.sddl ?? null, ctx) };
    } else {
      r.marker = { state: 'not-inspected', reason: 'Not inspected: the folder was not cleared by both reparse-point detections.' };
    }
    r.owner = r.contractA?.owner ?? 'UNCERTAIN';
    if (r.contractA !== null) {
      verdictsC.push(r.contractA.confidentiality);
      verdictsU.push(r.contractA.usability);
    }
    if (r.attempts.contract !== null) {
      verdictsC.push(r.attempts.contract.confidentiality);
      verdictsU.push(r.attempts.contract.usability);
    }
    const markerNamed = entries !== null && entries.includes(WORK_ROOT_MARKER_FILE);
    if (!proves) {
      rules.set('V10', 'NOT_APPLICABLE', 'No work-root journal proves that Boardroom created this folder (the journal arrives with step S3).');
      rules.set('V11', 'FAIL', 'The folder exists, but Boardroom cannot prove it created it; it is never adopted, whatever its content or permissions.');
      const nonEmptyUnmarked = entries !== null && entries.length > 0 && !markerNamed;
      rules.set('V12', nonEmptyUnmarked ? 'FAIL' : 'PASS', nonEmptyUnmarked ? 'Unmarked and not empty; nothing inside is named or read.' : entries === null ? 'Not listed.' : markerNamed ? 'A file with the marker\'s name is present (presence only; its content was not read).' : 'Empty.');
      existence = nonEmptyUnmarked ? 'FOREIGN' : 'EXISTS_NOT_OWNED';
      existenceReason = nonEmptyUnmarked ? 'V12: the folder exists, holds content and carries no Boardroom marker. Nothing inside is named, read or changed.' : 'V11: the folder already exists and Boardroom cannot prove it created it (no work-root journal before step S3). It is never adopted, and nothing inside it is read.';
    } else {
      rules.set('V11', 'PASS', 'Synthetic ownership evidence (test fixture only).');
      const own = new Set([WORK_ROOT_MARKER_FILE, ATTEMPTS_DIR_NAME]);
      const extra = entries === null ? null : entries.filter((e) => !own.has(e)).length;
      if (entries === null || r.contractA === null) {
        rules.set('V10', 'UNCERTAIN', 'The folder could not be verified.');
        existence = 'UNCERTAIN';
        existenceReason = 'V10: the work root could not be verified.';
      } else if (extra !== null && extra > 0) {
        rules.set('V10', 'FAIL', `${extra} unexpected entr${extra === 1 ? 'y' : 'ies'} in the work root (names not reported).`);
      } else if (r.contractA.outcome === 'NOT_MET' || r.attempts.contract?.outcome === 'NOT_MET') {
        rules.set('V10', 'FAIL', `Permission contract not met: ${[...(r.contractA.outcome === 'NOT_MET' ? r.contractA.findings : []), ...(r.attempts.contract?.outcome === 'NOT_MET' ? r.attempts.contract.findings : [])].join(' ')}`);
      } else if (r.marker.state !== 'valid' || attemptsState !== 'directory') {
        rules.set('V10', 'FAIL', r.marker.state !== 'valid' ? `Marker ${r.marker.state}.` : 'attempts\\ is missing.');
        existence = 'INCOMPLETE';
        existenceReason = `V10: creation is incomplete (${r.marker.state !== 'valid' ? `marker ${r.marker.state}` : 'attempts\\ missing'}). Resuming needs the same separate authorization as creation.`;
      } else if (r.contractA.outcome !== 'MET' || r.attempts.contract?.outcome !== 'MET') {
        rules.set('V10', 'UNCERTAIN', 'A permission contract could not be evaluated.');
        existence = 'UNCERTAIN';
        existenceReason = `V10: ${[...r.contractA.findings, ...(r.attempts.contract?.findings ?? [])][0] ?? 'contract not evaluated'}`;
      } else {
        rules.set('V10', 'PASS', 'Created by Boardroom (synthetic evidence), contract A on the work root, contract B on attempts\\, only the marker and attempts\\, valid marker.');
      }
      rules.set('V12', 'PASS', 'Marked by Boardroom.');
    }
  } else if (wExists === false) {
    r.owner = 'NOT_APPLICABLE';
    for (const id of ['V10', 'V11', 'V12'] as const) rules.set(id, 'NOT_APPLICABLE', 'The work root does not exist.');
  }

  if (g9Fail !== null) verdictsC.push('NOT_PRIVATE');
  r.confidentiality = combineConfidentiality(verdictsC);
  r.usability = wExists === true ? combineUsability(verdictsU) : 'NOT_EVALUATED';
  if (r.elevated === true) {
    r.owner = 'UNCERTAIN';
    r.confidentiality = 'UNCERTAIN';
    r.usability = 'UNCERTAIN';
  }

  // Status: INVALID > FOREIGN > EXISTS_NOT_OWNED > INCOMPLETE > UNCERTAIN > ABSENT / OK.
  r.rules = rules.list();
  const isExistenceFail = (x: WorkRootRule): boolean => x.id === 'V11' || (x.id === 'V12' && existence === 'FOREIGN') || (x.id === 'V10' && existence === 'INCOMPLETE');
  const firstRealFail = r.rules.find((x) => x.result === 'FAIL' && !isExistenceFail(x));
  let status: WorkRootStatus;
  let reason: string;
  if (firstRealFail !== undefined) {
    status = 'INVALID';
    reason = `${firstRealFail.id}: ${firstRealFail.detail}`;
  } else if (g9Fail !== null) {
    status = 'INVALID';
    reason = `G9: the chain above the work root could be deleted or replaced by another principal (${g9Fail}).`;
  } else if (existence === 'FOREIGN' || existence === 'EXISTS_NOT_OWNED' || existence === 'INCOMPLETE') {
    status = existence;
    reason = existenceReason;
  } else if (r.rules.some((x) => x.result === 'UNCERTAIN') || g9Uncertain !== null || existence === 'UNCERTAIN' || r.elevated === true || (win && sec === null) || wExists === null || r.rules.some((x) => x.result === 'NOT_EVALUATED' && ['V4', 'V6', 'V7'].includes(x.id))) {
    status = 'UNCERTAIN';
    const u = r.rules.find((x) => x.result === 'UNCERTAIN');
    reason = r.elevated === true ? 'I-2: the diagnostic runs elevated; owner and access were not evaluated, so the work root cannot be confirmed. Run it again from a normal (not elevated) window.' : u !== undefined ? `${u.id}: ${u.detail}` : g9Uncertain !== null ? `G9: ${g9Uncertain}` : existence === 'UNCERTAIN' ? existenceReason : 'The work root could not be fully verified.';
  } else if (wExists === false) {
    status = 'ABSENT';
    reason = 'The work root does not exist; its parent and every ancestor passed the read-only checks. Creating it is a separate, authorized step (S4); this tool never creates it.';
  } else {
    status = 'OK';
    reason = 'Created by Boardroom (synthetic test evidence only), every rule V1 to V12 and contracts A and B passed.';
  }
  return { report: { ...r, status, reason }, findings, ancestorsInspected: inspected, ancestorsComplete: reachedW || missingBelow };
}

/**
 * A-019-02: the marker's content is read only with trusted ownership
 * evidence, and then only as a verified regular file (both detections,
 * same device and file ID before and after opening, size limit). Without
 * that evidence only the presence of the name is reported.
 */
function markerFor(entries: readonly string[] | null, proves: boolean, guard: FsGuard, markerPath: string, io: VerifiedReadIo): { state: MarkerState; reason: string } {
  if (entries === null) return { state: 'not-inspected', reason: 'The work root could not be listed.' };
  if (!entries.includes(WORK_ROOT_MARKER_FILE)) return { state: 'absent', reason: 'No work-root marker.' };
  if (!proves) return { state: 'present-not-read', reason: 'A file with the work-root marker\'s name is present. Without trusted ownership evidence its content is not read; the name alone proves nothing (A-019-02).' };
  const got = readVerifiedFile(guard, markerPath, MARKER_READ_LIMIT, io);
  if (got.verdict.state !== 'file') return { state: 'malformed', reason: `The marker is not a verified regular file (${got.verdict.state}); it was not read.` };
  if (got.text === null) return { state: 'malformed', reason: 'The marker could not be read as the same verified regular file of at most 64 KB.' };
  return validateWorkRootMarker(got.text);
}

/** Convenience: validate without a probe answer (on Windows every component then stays unverified). */
export function validateWorkRootOffline(i: WorkRootInputs): WorkRootOutcome {
  return prepareWorkRoot(i).finish(null);
}
