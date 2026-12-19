/**
 * Runtime work root: configuration and read-only validation (Assignment
 * 005B.2B, step S2; ADR-007 sections 3 to 7).
 *
 * The work root is configured only by --work-root. There is no default, no
 * environment variable and no configuration file (E-10, option A): absent
 * means NOT_CONFIGURED. A configured but invalid value is INVALID; nothing
 * falls back to another source.
 *
 * Validation order (ADR-007 section 4, rules V1 to V12):
 *   1. lexical rules V1 to V3 and separation V5, before any file-system call;
 *   2. a lstat-only walk from the drive root down: V9 (parent exists), the
 *      Node link detection of V7, and the presence-only name scan of V8;
 *   3. one read-only Windows PowerShell probe per run (shared with
 *      executable metadata): attributes first, access lists only where no
 *      reparse point was found (second V7 detection), V4 volume, token;
 *   4. only when both detections found no reparse point anywhere in the
 *      chain: V6 canonical path (realpath), G9 on the ancestors, and for an
 *      existing folder its listing, marker and contracts (V10 to V12).
 * Attribute lookups (lstat, Get-Item) resolve a path's parent components as
 * any lookup does; nothing is listed, opened, read or resolved through a
 * folder until both detections have cleared it and every folder above it.
 *
 * Nothing is created, changed, adopted or repaired. No work-root journal
 * exists before step S3, so an existing folder is EXISTS_NOT_OWNED or
 * FOREIGN and can never be OK on a real PC. Tests may supply synthetic
 * ownership evidence inside confined fixtures; production never does.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EnvView } from './env-access.ts';
import { scanDirectory } from './isolation.ts';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT, type SecurityPathResult, type SecurityProbeResult } from './metadata-probe.ts';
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
  'The probe reads attributes before access lists and never reads an access list, lists a folder or resolves a path through a reparse point.',
];

// ---------------------------------------------------------------------------
// I/O (injectable for confined tests only)
// ---------------------------------------------------------------------------

/** Read-only file-system access used by the validation. Production uses NATIVE_WORK_ROOT_IO. */
export interface WorkRootIo {
  lstat(p: string): fs.Stats;
  /** "dev:ino" of an existing directory that is not a link, or null. */
  identity(p: string): string | null;
  realpath(p: string): string;
  readdir(p: string): string[];
  /** A regular file of at most `max` bytes, or null. */
  readSmallFile(p: string, max: number): string | null;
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
  readSmallFile: (p, max) => {
    try {
      const st = fs.lstatSync(p);
      if (!st.isFile() || st.size > max) return null;
      return fs.readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  },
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

/** What the single readiness probe must read for the work root. */
export interface WorkRootProbeNeeds {
  /** Drive root first, down to the parent; then the work root and attempts\ when they exist. */
  chain: string[];
  volumeRoot: string | null;
}

export interface WorkRootOutcome {
  report: WorkRootReport;
  /** Presence-only findings in the work root's ancestors (directories as labels, never full paths). */
  findings: AncestorFinding[];
  ancestorsInspected: number;
}

export interface PreparedWorkRoot {
  /** null when nothing needs the probe (not configured, or refused before any file-system access). */
  needs: WorkRootProbeNeeds | null;
  /** Completes the validation with the probe's security result (null or undefined when it is unavailable). */
  finish(security: SecurityProbeResult | null | undefined): WorkRootOutcome;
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
 * Phase 1 (no probe): configuration, lexical and separation rules, and the
 * lstat-only walk. Returns what the probe must read and a function that
 * completes the validation.
 */
export function prepareWorkRoot(i: WorkRootInputs): PreparedWorkRoot {
  const io = i.io ?? NATIVE_WORK_ROOT_IO;
  const r = baseReport(i.configured);
  r.ownershipEvidence = i.ownershipEvidence !== undefined ? 'synthetic-test-only' : 'none';
  const rules = new Rules();
  const done = (status: WorkRootStatus, reason: string, findings: AncestorFinding[] = [], inspected = 0): PreparedWorkRoot => {
    const report: WorkRootReport = { ...r, status, reason, rules: rules.list() };
    return { needs: null, finish: () => ({ report, findings, ancestorsInspected: inspected }) };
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

  // lstat-only walk, drive root first (V9, V7 Node detection, V8 names).
  const chain = lex.chain; // [root, ..., parent, W]
  const findings: AncestorFinding[] = [];
  const ancestors: WorkRootAncestor[] = [];
  let inspected = 0;
  let wExists: boolean | null = null;
  let attemptsState: WorkRootReport['attempts']['state'] = 'not-inspected';
  const walkProblems: { rule: RuleId; result: RuleResult; reason: string }[] = [];
  const depthOf = (idx: number): number => chain.length - 1 - idx;
  let stopped = false;
  for (let idx = 0; idx < chain.length && !stopped; idx++) {
    const p = chain[idx]!;
    const isW = idx === chain.length - 1;
    let st: fs.Stats | null = null;
    try {
      st = io.lstat(p);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        if (isW) wExists = false;
        else walkProblems.push({ rule: 'V9', result: 'FAIL', reason: idx === chain.length - 2 ? 'The parent folder of the work root does not exist (at most one level may be missing).' : 'More than one level of the work root path is missing.' });
      } else {
        walkProblems.push({ rule: 'V7', result: 'UNCERTAIN', reason: `${isW ? 'The work root' : 'An ancestor'} could not be inspected (${code ?? 'error'}).` });
      }
      stopped = true;
      continue;
    }
    if (st.isSymbolicLink()) {
      walkProblems.push({ rule: 'V7', result: 'FAIL', reason: `${isW ? 'The work root' : 'An ancestor of the work root'} is a symbolic link or junction (lstat); Boardroom does not follow links.` });
      if (!isW) ancestors.unshift({ label: labelFor(depthOf(idx), i.platform), driveRoot: idx === 0, nodeLink: true, reparse: 'unknown', rights: 'NOT_EVALUATED', owner: null, findings: ['Link or junction (lstat).'] });
      stopped = true;
      continue;
    }
    if (!st.isDirectory()) {
      walkProblems.push({ rule: 'V7', result: 'FAIL', reason: `${isW ? 'A file exists where the work root should be' : 'An ancestor of the work root is not a directory'}.` });
      stopped = true;
      continue;
    }
    if (isW) {
      wExists = true;
      try {
        const a = io.lstat((i.platform === 'win32' ? path.win32 : path.posix).join(p, ATTEMPTS_DIR_NAME));
        attemptsState = a.isSymbolicLink() ? 'link' : a.isDirectory() ? 'directory' : 'not-a-directory';
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        attemptsState = code === 'ENOENT' ? 'absent' : 'not-inspected';
        if (code !== 'ENOENT') walkProblems.push({ rule: 'V7', result: 'UNCERTAIN', reason: `attempts\\ could not be inspected (${code ?? 'error'}).` });
      }
      if (attemptsState === 'link') walkProblems.push({ rule: 'V7', result: 'FAIL', reason: 'attempts\\ is a symbolic link or junction (lstat).' });
      continue;
    }
    // An existing ancestor: presence-only name scan (V8). Outside the profile every listed name is contamination.
    inspected += 1;
    const label = labelFor(depthOf(idx), i.platform);
    const scanned = scanDirectory(p, { platform: i.platform, profileDir: i.profileDir, lstat: (x) => io.lstat(x) }).map((f): AncestorFinding => ({
      ...f,
      directory: label,
      classification: f.classification === 'personal-home' ? 'contamination' : f.classification,
      note: f.classification === 'personal-home' ? 'A provider folder above the work root (outside the user profile, so it is contamination, not a personal home).' : f.note,
    }));
    findings.push(...scanned);
    ancestors.unshift({ label, driveRoot: idx === 0, nodeLink: false, reparse: 'unknown', rights: 'NOT_EVALUATED', owner: null, findings: [] });
  }
  for (const wp of walkProblems) rules.set(wp.rule, wp.result, wp.reason);
  if (!walkProblems.some((x) => x.rule === 'V9')) rules.set('V9', 'PASS', wExists === false ? 'The work root is absent; its parent exists.' : 'Every folder of the path exists.');
  const contamination = findings.filter((f) => f.classification === 'contamination');
  const inaccessible = findings.filter((f) => f.classification === 'inaccessible');
  if (contamination.length > 0) rules.set('V8', 'FAIL', `Instruction or configuration names above the work root: ${[...new Set(contamination.map((c) => c.name))].join(', ')}${contamination.some((c) => c.name === '.git') ? ' (inside a Git work tree)' : ''}.`);
  else if (inaccessible.length > 0) rules.set('V8', 'UNCERTAIN', `${inaccessible.length} name check(s) above the work root could not be completed.`);
  else if (!stopped || wExists === false) rules.set('V8', 'PASS', 'No listed instruction or configuration name in any ancestor; not inside a Git work tree.');
  r.ancestors = ancestors;
  r.exists = wExists;
  r.attempts = { state: attemptsState, contract: null };

  const nodeFailed = walkProblems.some((x) => x.result === 'FAIL') || contamination.length > 0;
  if (nodeFailed) {
    const first = rules.firstWith('FAIL')!;
    return done('INVALID', `${first.id}: ${first.detail}`, findings, inspected);
  }

  // The probe reads the existing chain: drive root down to the parent, then W and attempts\ when they exist.
  const probeChain = chain.slice(0, -1);
  if (wExists === true) probeChain.push(w);
  if (wExists === true && attemptsState === 'directory') probeChain.push((i.platform === 'win32' ? path.win32 : path.posix).join(w, ATTEMPTS_DIR_NAME));
  const walkUncertain = walkProblems.some((x) => x.result === 'UNCERTAIN');
  const needs: WorkRootProbeNeeds | null = i.platform === 'win32' && !walkUncertain ? { chain: probeChain, volumeRoot: chain[0]! } : null;

  return {
    needs,
    finish: (security) => finishWorkRoot({ i, io, r, rules, w, chain, probeChain, findings, inspected, ancestors, wExists, attemptsState, walkUncertain, security: needs === null ? null : (security ?? null) }),
  };
}

interface FinishState {
  i: WorkRootInputs;
  io: WorkRootIo;
  r: WorkRootReport;
  rules: Rules;
  w: string;
  chain: string[];
  probeChain: string[];
  findings: AncestorFinding[];
  inspected: number;
  ancestors: WorkRootAncestor[];
  wExists: boolean | null;
  attemptsState: WorkRootReport['attempts']['state'];
  walkUncertain: boolean;
  security: SecurityProbeResult | null;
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

function finishWorkRoot(s: FinishState): WorkRootOutcome {
  const { i, io, r, rules, w } = s;
  const win = i.platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const sec = s.security;
  const ctx: EvaluationContext = { token: sec?.token ?? null };
  r.elevated = sec?.token?.elevated ?? null;

  if (!win) {
    rules.set('V4', 'UNCERTAIN', `Volume type and format are checked on Windows only (platform ${i.platform}).`);
    rules.set('V7', 'UNCERTAIN', 'The ReparsePoint attribute (second detection) is read on Windows only.');
    rules.set('V6', 'NOT_EVALUATED', 'Canonical-path comparison runs only after both reparse-point detections.');
  } else if (sec === null) {
    rules.set('V4', 'UNCERTAIN', s.walkUncertain ? 'Not read: the path could not be fully inspected.' : 'Volume not read: the probe was unavailable, failed or timed out.');
    rules.set('V7', 'UNCERTAIN', 'Attributes not read: the probe was unavailable, failed or timed out (a reparse point Node does not report cannot be excluded).');
  }

  // Attributes of the chain (second V7 detection). probeChain[k] lines up with sec.paths[k].
  let chainVerified = win && sec !== null;
  const pathResult = (k: number): SecurityPathResult | null => (sec === null ? null : (sec.paths[k] ?? null));
  const ancestorCount = s.probeChain.length - (s.wExists === true ? 1 : 0) - (s.wExists === true && s.attemptsState === 'directory' ? 1 : 0);
  if (win && sec !== null) {
    if (sec.volume === null) rules.set('V4', 'UNCERTAIN', 'The volume type and format could not be read.');
    else {
      r.volume = { drive: s.chain[0]!.slice(0, 2), driveType: sec.volume.driveType, driveFormat: sec.volume.driveFormat, basis: 'probe' };
      if (sec.volume.driveType !== 'Fixed') rules.set('V4', sec.volume.driveType === 'Unknown' ? 'UNCERTAIN' : 'FAIL', `The drive is ${sec.volume.driveType}, not a local fixed drive.`);
      else if (sec.volume.driveFormat === null) rules.set('V4', 'UNCERTAIN', 'The file-system format could not be read.');
      else if (sec.volume.driveFormat !== 'NTFS') rules.set('V4', 'FAIL', `The drive is formatted ${sec.volume.driveFormat}, not NTFS.`);
      else rules.set('V4', 'PASS', 'Local fixed drive formatted NTFS.');
    }
    for (let k = 0; k < s.probeChain.length; k++) {
      const pr = pathResult(k);
      const what = k < ancestorCount ? 'An ancestor' : k === ancestorCount ? 'The work root' : 'attempts\\';
      let reparse: WorkRootAncestor['reparse'] = 'unknown';
      if (pr === null) {
        rules.set('V7', 'UNCERTAIN', `${what}: the probe result is missing or malformed.`);
        chainVerified = false;
      } else if (pr.error === 'reparse-point') {
        reparse = 'reparse-point';
        rules.set('V7', 'FAIL', `${what} carries the ReparsePoint attribute (probe), which Node's lstat did not report; its access list was not read.`);
        chainVerified = false;
      } else if (pr.error === 'attributes-unavailable' || pr.error === 'skipped-below-reparse-point' || pr.attributes === null) {
        rules.set('V7', 'UNCERTAIN', `${what}: attributes could not be read.`);
        chainVerified = false;
      } else if ((pr.attributes & ATTRIBUTE_DIRECTORY) === 0) {
        rules.set('V7', 'UNCERTAIN', `${what}: the probe and lstat disagree about the folder type.`);
        chainVerified = false;
      } else reparse = 'none';
      if (k < ancestorCount) {
        const a = s.ancestors[ancestorCount - 1 - k];
        if (a !== undefined) a.reparse = reparse;
      }
    }
    if (chainVerified) rules.set('V7', 'PASS', 'No link, junction or other reparse point in the chain (lstat and the ReparsePoint attribute).');
  }

  // V6 and G9 only once both detections cleared the whole chain.
  const verdictsC: ConfidentialityVerdict[] = [];
  const verdictsU: UsabilityVerdict[] = [];
  let g9Fail: string | null = null;
  let g9Uncertain: string | null = null;
  if (chainVerified) {
    const nearest = s.wExists === true ? w : P.dirname(w);
    try {
      const real = io.realpath(nearest);
      const same = win ? real.toLowerCase() === nearest.toLowerCase() : real === nearest;
      rules.set('V6', same ? 'PASS' : 'FAIL', same ? 'The real path equals the lexical path.' : 'The real path differs from the lexical path (short name, subst drive or link).');
    } catch (e) {
      rules.set('V6', 'UNCERTAIN', `The real path could not be determined (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
    }
    for (let k = 0; k < ancestorCount; k++) {
      const a = s.ancestors[ancestorCount - 1 - k]!;
      const g = evaluateAncestorRights(pathResult(k)?.sddl ?? null, ctx);
      a.rights = g.verdict;
      a.owner = g.owner;
      a.findings = g.findings;
      if (g.verdict === 'FAIL' && g9Fail === null) g9Fail = `${a.label}: ${g.findings.find((f) => f.startsWith('G9')) ?? 'G9 failed'}`;
      if (g.verdict === 'UNCERTAIN' && g9Uncertain === null) g9Uncertain = `${a.label}: ${g.findings[0] ?? 'not evaluated'}`;
      verdictsC.push(g.verdict === 'PASS' ? 'PRIVATE' : g.verdict === 'FAIL' ? 'NOT_PRIVATE' : 'UNCERTAIN');
    }
  } else if (win && sec !== null) {
    rules.set('V6', 'NOT_EVALUATED', 'Not evaluated: a reparse point or an unreadable folder in the chain must not be resolved.');
  } else if (win) {
    rules.set('V6', 'NOT_EVALUATED', 'Not evaluated without the probe (realpath would resolve an unverified reparse point).');
  }

  // Existing work root: listing, marker and contracts only when verified; never adopted (V10 to V12).
  let existence: WorkRootStatus | null = null;
  let existenceReason = '';
  if (s.wExists === true) {
    const identity = io.identity(w);
    const proves = i.ownershipEvidence !== undefined && i.ownershipEvidence.provesCreation(cmpForm(w, i.platform) ?? w, identity);
    let entries: string[] | null = null;
    if (chainVerified) {
      try {
        entries = io.readdir(w);
      } catch {
        entries = null;
      }
      r.entryCount = entries === null ? null : entries.length;
      const markerPresent = entries !== null && entries.includes(WORK_ROOT_MARKER_FILE);
      r.marker = entries === null ? { state: 'not-inspected', reason: 'The work root could not be listed.' } : markerPresent ? validateWorkRootMarker(io.readSmallFile(P.join(w, WORK_ROOT_MARKER_FILE), MARKER_READ_LIMIT)) : { state: 'absent', reason: 'No work-root marker.' };
      const wk = ancestorCount;
      r.contractA = evaluateContractA(pathResult(wk)?.sddl ?? null, ctx);
      if (s.attemptsState === 'directory') r.attempts = { state: 'directory', contract: evaluateInheritedContract('B', pathResult(wk + 1)?.sddl ?? null, ctx) };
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
    if (!proves) {
      rules.set('V10', 'NOT_APPLICABLE', 'No work-root journal proves that Boardroom created this folder (the journal arrives with step S3).');
      rules.set('V11', 'FAIL', 'The folder exists, but Boardroom cannot prove it created it; it is never adopted, whatever its content or permissions.');
      const nonEmptyUnmarked = entries !== null && entries.length > 0 && !entries.includes(WORK_ROOT_MARKER_FILE);
      rules.set('V12', nonEmptyUnmarked ? 'FAIL' : 'PASS', nonEmptyUnmarked ? 'Unmarked and not empty; nothing inside is named or read.' : entries === null ? 'Not listed.' : 'Empty or marked.');
      existence = nonEmptyUnmarked ? 'FOREIGN' : 'EXISTS_NOT_OWNED';
      existenceReason = nonEmptyUnmarked ? 'V12: the folder exists, holds content and carries no Boardroom marker. Nothing inside is named, read or changed.' : 'V11: the folder already exists and Boardroom cannot prove it created it (no work-root journal before step S3). It is never adopted.';
    } else {
      rules.set('V11', 'PASS', 'Synthetic ownership evidence (test fixture only).');
      const own = new Set([WORK_ROOT_MARKER_FILE, ATTEMPTS_DIR_NAME]);
      const extra = entries === null ? null : entries.filter((e) => !own.has(e)).length;
      if (!chainVerified || entries === null || r.contractA === null) {
        rules.set('V10', 'UNCERTAIN', 'The folder could not be verified.');
        existence = 'UNCERTAIN';
        existenceReason = 'V10: the work root could not be verified.';
      } else if (extra !== null && extra > 0) {
        rules.set('V10', 'FAIL', `${extra} unexpected entr${extra === 1 ? 'y' : 'ies'} in the work root (names not reported).`);
      } else if (r.contractA.outcome === 'NOT_MET' || r.attempts.contract?.outcome === 'NOT_MET') {
        rules.set('V10', 'FAIL', `Permission contract not met: ${[...(r.contractA.outcome === 'NOT_MET' ? r.contractA.findings : []), ...(r.attempts.contract?.outcome === 'NOT_MET' ? r.attempts.contract.findings : [])].join(' ')}`);
      } else if (r.marker.state !== 'valid' || s.attemptsState !== 'directory') {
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
  } else if (s.wExists === false) {
    r.owner = 'NOT_APPLICABLE';
    for (const id of ['V10', 'V11', 'V12'] as const) rules.set(id, 'NOT_APPLICABLE', 'The work root does not exist.');
  }

  if (g9Fail !== null) verdictsC.push('NOT_PRIVATE');
  r.confidentiality = combineConfidentiality(verdictsC);
  r.usability = s.wExists === true ? combineUsability(verdictsU) : 'NOT_EVALUATED';
  if (r.elevated === true) {
    r.owner = 'UNCERTAIN';
    r.confidentiality = 'UNCERTAIN';
    r.usability = 'UNCERTAIN';
  }

  // Status: INVALID > FOREIGN > EXISTS_NOT_OWNED > INCOMPLETE > UNCERTAIN > ABSENT / OK.
  r.rules = rules.list();
  const fail = rules.firstWith('FAIL');
  const ruleFail = fail !== undefined && !(fail.id === 'V11' || (fail.id === 'V12' && existence === 'FOREIGN') || (fail.id === 'V10' && existence === 'INCOMPLETE'));
  let status: WorkRootStatus;
  let reason: string;
  const firstRealFail = r.rules.find((x) => x.result === 'FAIL' && !(x.id === 'V11' || (x.id === 'V12' && existence === 'FOREIGN') || (x.id === 'V10' && existence === 'INCOMPLETE')));
  if (ruleFail && firstRealFail !== undefined) {
    status = 'INVALID';
    reason = `${firstRealFail.id}: ${firstRealFail.detail}`;
  } else if (g9Fail !== null) {
    status = 'INVALID';
    reason = `G9: the chain above the work root could be deleted or replaced by another principal (${g9Fail}).`;
  } else if (existence === 'FOREIGN' || existence === 'EXISTS_NOT_OWNED' || existence === 'INCOMPLETE') {
    status = existence;
    reason = existenceReason;
  } else if (r.rules.some((x) => x.result === 'UNCERTAIN') || g9Uncertain !== null || existence === 'UNCERTAIN' || r.elevated === true || (win && sec === null) || r.rules.some((x) => x.result === 'NOT_EVALUATED' && ['V4', 'V6', 'V7'].includes(x.id))) {
    status = 'UNCERTAIN';
    const u = r.rules.find((x) => x.result === 'UNCERTAIN');
    reason = r.elevated === true ? 'I-2: the diagnostic runs elevated; owner and access were not evaluated, so the work root cannot be confirmed. Run it again from a normal (not elevated) window.' : u !== undefined ? `${u.id}: ${u.detail}` : g9Uncertain !== null ? `G9: ${g9Uncertain}` : existence === 'UNCERTAIN' ? existenceReason : 'The work root could not be fully verified.';
  } else if (s.wExists === false) {
    status = 'ABSENT';
    reason = 'The work root does not exist; its parent and every ancestor passed the read-only checks. Creating it is a separate, authorized step (S4); this tool never creates it.';
  } else {
    status = 'OK';
    reason = 'Created by Boardroom (synthetic test evidence only), every rule V1 to V12 and contracts A and B passed.';
  }
  return { report: { ...r, status, reason }, findings: s.findings, ancestorsInspected: s.inspected };
}

/** Convenience: validate without a probe result (the probe is unavailable). */
export function validateWorkRootOffline(i: WorkRootInputs): WorkRootOutcome {
  return prepareWorkRoot(i).finish(null);
}
