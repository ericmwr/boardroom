/**
 * Dedicated provider homes: read-only inspection, an initialization plan
 * (the preview of every proposed file-system change), and the explicit
 * initialization that carries the plan out.
 *
 * Default root: %LOCALAPPDATA%\Boardroom\providers\{codex,claude,grok}.
 *
 * Rules:
 * - Inspection never creates, changes or deletes anything.
 * - Initialization only creates directories that are absent and files that
 *   are absent (exclusive create). It never overwrites, never deletes, never
 *   follows a symbolic link or junction, and never writes into a directory
 *   that holds content it did not create.
 * - Only Boardroom's own files (marker and templates) are ever opened, and
 *   only inside a home carrying Boardroom's marker. Other entries (for
 *   example a sign-in store created later by the provider) are counted,
 *   never named, read or copied.
 * - The root must lie outside the Git repository and outside any Git work
 *   tree, and outside the personal provider homes.
 * - 004B.2: no existing ancestor of the root may be a link or junction; the
 *   ownership marker is validated field by field (F-008); every condition the
 *   plan relied on is re-checked immediately before the first write and
 *   before each write (F-009). The marker is an organizational safeguard,
 *   not a security boundary.
 * - 005B.2B (ADR-007): initialization never plans or creates a working
 *   directory or a runtime work root (the legacy <parent of root>\work step
 *   is removed); creating the work root is a separate, authorized step (S4).
 *   Contract D of a home is read by the readiness probe and never repaired.
 * - 005B.2C (Architect finding A-019-03): every inspection runs after the
 *   single readiness probe and through the ordered guard (fs-guard.ts). A
 *   component's own metadata is taken only after its parent passed every
 *   reparse-point detection; a home is listed, and its marker and templates
 *   are read, only once the home itself passed. On Windows, without a usable
 *   probe answer, the root or home is UNVERIFIED and nothing inside it is
 *   inspected. Marker and template reads are verified reads (same device
 *   and file ID before and after opening). Revalidation and application
 *   (--init --apply, not authorized on Eric's PC) keep their Node checks.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EnvView } from './env-access.ts';
import { componentsOf, FsGuard, NATIVE_VERIFIED_READ_IO, readVerifiedFile, type ProbeNode, type ProbeTarget } from './fs-guard.ts';
import type { SecurityProbeResult } from './metadata-probe.ts';
import { PROVIDER_SPECS } from './providers.ts';
import { HOME_MARKER_FILE, MARKER_KEYS, MARKER_SCHEMA, MARKER_SCHEMA_VERSION, markerContent, shortHash, templateSetHash, templateSetId, TEMPLATES } from './templates.ts';
import {
  READINESS_PROVIDERS,
  type DirectoryPrecondition,
  type HomeAssessment,
  type HomePrivacyReport,
  type MarkerState,
  type InitPlan,
  type InitResult,
  type InitStep,
  type ProvidersRootInfo,
  type ReadinessProvider,
  type TemplateFileState,
} from './types.ts';

const OWN_FILE_READ_LIMIT = 64 * 1024;
const MAX_MISSING_ANCESTORS = 2;

export interface RootOptions {
  platform: NodeJS.Platform;
  env: EnvView;
  homeDir: string;
  repoRoot: string;
  /** Absolute override for the providers root (tests, or a reviewed alternative location). */
  override?: string;
}

function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function norm(p: string, platform: NodeJS.Platform): string {
  const r = path.resolve(p);
  return platform === 'win32' ? r.toLowerCase() : r;
}

/** True when child is parent or lies inside it. */
export function isWithin(child: string, parent: string, platform: NodeJS.Platform): boolean {
  const c = norm(child, platform);
  const p = norm(parent, platform);
  if (c === p) return true;
  const rel = path.relative(p, c);
  return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Nearest Git work tree containing p (looks for a .git entry in p and its ancestors), or null. */
export function enclosingGitTree(p: string): string | null {
  let dir = path.resolve(p);
  for (;;) {
    if (lstatOrNull(path.join(dir, '.git')) !== null) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function defaultProvidersRoot(platform: NodeJS.Platform, env: EnvView, homeDir: string): string | null {
  if (platform === 'win32') {
    const lad = env.get('LOCALAPPDATA');
    return lad === undefined || !path.isAbsolute(lad) ? null : path.join(lad, 'Boardroom', 'providers');
  }
  // Not the target platform; used for cloud runs only.
  const xdg = env.get('XDG_DATA_HOME');
  const base = xdg !== undefined && path.isAbsolute(xdg) ? xdg : path.join(homeDir, '.local', 'share');
  return path.join(base, 'Boardroom', 'providers');
}

/**
 * The guard for the providers root and the homes: host path rules; on
 * Windows the probe tree and answer (none = every component unverified).
 */
export function homesGuard(platform: NodeJS.Platform, probe: { nodes: readonly ProbeNode[]; result: SecurityProbeResult | null } | null): FsGuard {
  return new FsGuard({ api: path, caseInsensitive: platform === 'win32', lstat: (p) => fs.lstatSync(p), ...(platform === 'win32' ? { probe: probe ?? { nodes: [], result: null } } : {}) });
}

/** The providers root's location by its text only (no file-system access), or a refusal. */
export function providersRootLocation(o: RootOptions): { root: string | null; source: ProvidersRootInfo['source']; refusal: ProvidersRootInfo | null } {
  const source: ProvidersRootInfo['source'] = o.override !== undefined ? 'override' : 'default';
  const root = o.override ?? defaultProvidersRoot(o.platform, o.env, o.homeDir);
  const refuse = (status: ProvidersRootInfo['status'], reason: string): { root: string | null; source: ProvidersRootInfo['source']; refusal: ProvidersRootInfo } => ({ root, source, refusal: { path: root, source, status, reason, exists: false, missingAncestors: [] } });
  if (root === null) return refuse('UNAVAILABLE', 'LOCALAPPDATA is not set, so the default location cannot be determined.');
  if (!path.isAbsolute(root)) return refuse('INVALID', 'The providers root must be an absolute path.');
  if (isWithin(root, o.repoRoot, o.platform) || isWithin(o.repoRoot, root, o.platform)) return refuse('INVALID', 'The providers root must lie outside the Boardroom Git repository.');
  for (const personal of ['.claude', '.codex', '.grok', '.claude.json']) {
    if (isWithin(root, path.join(o.homeDir, personal), o.platform)) return refuse('INVALID', `The providers root must not lie inside a personal provider location (~/${personal}).`);
  }
  return { root, source, refusal: null };
}

/**
 * What the single readiness probe must read for the providers root (Windows):
 * the root's chain, each home, and each home's own files (marker and
 * templates). Pure; the probe walks it root to leaf.
 */
export function homesProbeTargets(o: RootOptions): ProbeTarget[] {
  const loc = providersRootLocation(o);
  if (loc.refusal !== null || loc.root === null) return [];
  const out: ProbeTarget[] = [];
  for (const provider of READINESS_PROVIDERS) {
    const home = homePath(loc.root, provider);
    // Contract D needs the home's own access list; its parents and files: attributes only.
    out.push({ path: home, api: path, caseInsensitive: o.platform === 'win32', acl: 'leaf' });
    for (const f of [HOME_MARKER_FILE, ...TEMPLATES[provider].map((t) => t.fileName)]) out.push({ path: path.join(home, f), api: path, caseInsensitive: o.platform === 'win32', acl: 'none' });
  }
  return out;
}

export function resolveProvidersRoot(o: RootOptions, guard: FsGuard): ProvidersRootInfo {
  const loc = providersRootLocation(o);
  if (loc.refusal !== null) return loc.refusal;
  const root = loc.root!;
  const source = loc.source;
  // Root to leaf: each component only after its parent passed every reparse-point detection.
  const comps = componentsOf(root, path);
  let lastDir = -1;
  for (let k = 0; k < comps.length; k++) {
    const v = guard.dir(comps[k]!);
    if (v.state === 'directory') {
      lastDir = k;
      continue;
    }
    if (v.state === 'absent') break;
    const exists = k === comps.length - 1;
    if (v.state === 'link' || v.state === 'reparse-point') return { path: root, source, status: 'INVALID', reason: 'The providers root or one of its parents is a symbolic link or junction (or another reparse point); Boardroom does not follow links.', exists, missingAncestors: [] };
    if (v.state === 'not-a-directory') return { path: root, source, status: 'INVALID', reason: 'The providers root or one of its parents exists but is not a directory.', exists, missingAncestors: [] };
    return { path: root, source, status: 'UNVERIFIED', reason: `The providers root or one of its parents could not be verified, so nothing beneath it was inspected: ${v.reason}`, exists: false, missingAncestors: [] };
  }
  if (lastDir === -1) return { path: root, source, status: 'INVALID', reason: 'No existing parent directory was found.', exists: false, missingAncestors: [] };
  const missing = comps.slice(lastDir + 1);
  if (missing.length > MAX_MISSING_ANCESTORS + 1) return { path: root, source, status: 'INVALID', reason: 'Too many missing parent directories; the location looks wrong.', exists: false, missingAncestors: [] };
  // Presence of .git inside each verified folder (the folders themselves already passed).
  for (let k = lastDir; k >= 0; k--) {
    if (lstatOrNull(path.join(comps[k]!, '.git')) !== null) return { path: root, source, status: 'INVALID', reason: 'The providers root lies inside a Git work tree; it must stay outside every repository.', exists: missing.length === 0, missingAncestors: [] };
  }
  const exists = missing.length === 0;
  return { path: root, source, status: 'OK', reason: exists ? 'Exists.' : 'Does not exist yet (initialization would create it).', exists, missingAncestors: missing.filter((m) => m !== root) };
}

/**
 * Checks an existing directory and every ancestor up to the file-system root
 * for links and junctions (lstat only). Returns a problem description, or null.
 */
export function linkInAncestors(dir: string): string | null {
  let cur = path.resolve(dir);
  for (;;) {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(cur);
    } catch (e) {
      return `A parent folder could not be verified (${(e as NodeJS.ErrnoException).code ?? 'error'}); Boardroom fails closed.`;
    }
    if (st.isSymbolicLink()) return 'A parent folder is a symbolic link or junction; Boardroom does not follow links.';
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

export function homePath(root: string, provider: ReadinessProvider): string {
  return path.join(root, provider);
}

/** Revalidation and application only (Node checks; --init --apply). */
function readOwnFile(p: string): string | null {
  try {
    const st = fs.lstatSync(p);
    if (!st.isFile() || st.size > OWN_FILE_READ_LIMIT) return null;
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

/** Inspection: a verified read through the guard (A-019-03). */
function readGuarded(guard: FsGuard, p: string): string | null {
  return readVerifiedFile(guard, p, OWN_FILE_READ_LIMIT, NATIVE_VERIFIED_READ_IO).text;
}

/** Device and file identity of an existing directory (not a link), or null. */
export function dirIdentity(p: string): string | null {
  try {
    const st = fs.lstatSync(p, { bigint: true });
    if (st.isSymbolicLink() || !st.isDirectory()) return null;
    return `${st.dev}:${st.ino}`;
  } catch {
    return null;
  }
}

function listSorted(p: string): string[] | null {
  try {
    return fs.readdirSync(p).sort();
  } catch {
    return null;
  }
}

/**
 * Validate an ownership marker's text for a provider (F-008). Strict: every
 * required field with its exact type and value, and no unknown fields.
 */
export function validateMarker(text: string | null, provider: ReadinessProvider): { state: MarkerState; reason: string } {
  if (text === null) return { state: 'malformed', reason: 'The marker is not a readable regular file of at most 64 KB.' };
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return { state: 'malformed', reason: 'The marker is not valid JSON.' };
  }
  if (typeof j !== 'object' || j === null || Array.isArray(j)) return { state: 'malformed', reason: 'The marker is not a JSON object.' };
  const m = j as Record<string, unknown>;
  if (m.boardroom === 'provider-home' && m.schema === undefined && m.schemaVersion === undefined) {
    return { state: 'unsupported-version', reason: 'The marker uses the earlier 004B format (schema version 1). It is not upgraded automatically.' };
  }
  if (m.schema !== MARKER_SCHEMA) return { state: 'malformed', reason: 'The marker schema identifier is missing or wrong.' };
  if (typeof m.schemaVersion !== 'number' || !Number.isInteger(m.schemaVersion)) return { state: 'malformed', reason: 'schemaVersion is missing or not an integer.' };
  if (m.schemaVersion !== MARKER_SCHEMA_VERSION) return { state: 'unsupported-version', reason: `Marker schema version ${m.schemaVersion} is not supported (expected ${MARKER_SCHEMA_VERSION}).` };
  const unknown = Object.keys(m).filter((k) => !(MARKER_KEYS as readonly string[]).includes(k));
  if (unknown.length > 0) return { state: 'malformed', reason: `The marker has ${unknown.length} unexpected field(s).` };
  for (const k of MARKER_KEYS) {
    if (k === 'schemaVersion') continue;
    if (typeof m[k] !== 'string' || (m[k] as string).length === 0) return { state: 'malformed', reason: `Required field "${k}" is missing or not a non-empty string.` };
  }
  if (m.boardroom !== 'provider-home') return { state: 'malformed', reason: 'The marker does not identify a Boardroom provider home.' };
  if (!/^[0-9a-f]{16}$/.test(m.templateSetHash as string)) return { state: 'malformed', reason: 'templateSetHash is not 16 lower-case hex characters.' };
  if (m.provider !== provider) return { state: 'conflicting', reason: `The marker names provider "${String(m.provider).slice(0, 20)}", not "${provider}".` };
  if (m.homeVariable !== PROVIDER_SPECS[provider].homeVariable) return { state: 'conflicting', reason: `The marker names home variable "${String(m.homeVariable).slice(0, 40)}", not ${PROVIDER_SPECS[provider].homeVariable}.` };
  if (m.templateSet !== templateSetId(provider) || m.templateSetHash !== templateSetHash(provider)) {
    return { state: 'template-set-mismatch', reason: `The home was initialized with template set ${String(m.templateSet).slice(0, 40)} (${String(m.templateSetHash)}); the reviewed set is ${templateSetId(provider)} (${templateSetHash(provider)}). Nothing is changed automatically.` };
  }
  return { state: 'valid', reason: 'Valid Boardroom marker for this provider and template set.' };
}

function templateFileState(guard: FsGuard, home: string, fileName: string, content: string, entries: readonly string[]): TemplateFileState {
  if (!entries.includes(fileName)) return 'absent';
  const p = path.join(home, fileName);
  if (guard.leaf(p).state !== 'file') return 'not-a-regular-file';
  const text = readGuarded(guard, p);
  return text !== null && shortHash(text) === shortHash(content) ? 'matches' : 'differs';
}

export const HOME_PRIVACY_NOT_APPLICABLE: HomePrivacyReport = { privacy: 'NOT_APPLICABLE', reason: 'The dedicated home does not exist as a plain folder; contract D does not apply.', contract: null };
export const HOME_PRIVACY_NOT_EVALUATED: HomePrivacyReport = { privacy: 'NOT_EVALUATED', reason: 'Contract D (owner and access list of the home) was not read in this run.', contract: null };

/** Homes whose access list contract D applies to: existing plain folders. */
export const HOME_PRIVACY_UNVERIFIED: HomePrivacyReport = { privacy: 'NOT_EVALUATED', reason: 'Contract D was not read: the home could not be cleared by every reparse-point detection.', contract: null };

export function homeNeedsPrivacyCheck(h: HomeAssessment): boolean {
  return h.path !== null && (h.status === 'EMPTY' || h.status === 'INITIALIZED' || h.status === 'MODIFIED' || h.status === 'FOREIGN');
}

/** Read-only inspection of one dedicated home. */
export function inspectHome(rootInfo: ProvidersRootInfo, provider: ReadinessProvider, guard: FsGuard): HomeAssessment {
  const h = inspectHomeOnly(rootInfo, provider, guard);
  if (h.status === 'UNVERIFIED') return { ...h, privacy: HOME_PRIVACY_UNVERIFIED };
  return homeNeedsPrivacyCheck(h) ? { ...h, privacy: HOME_PRIVACY_NOT_EVALUATED } : h;
}

function inspectHomeOnly(rootInfo: ProvidersRootInfo, provider: ReadinessProvider, guard: FsGuard): HomeAssessment {
  const spec = PROVIDER_SPECS[provider];
  const templates = TEMPLATES[provider];
  const base = { provider, homeVariable: spec.homeVariable, markerPresent: false, marker: { state: 'not-inspected' as MarkerState, reason: 'Not inspected.' }, otherEntryCount: null as number | null, privacy: HOME_PRIVACY_NOT_APPLICABLE };
  const notInspected = templates.map((t) => ({ name: t.fileName, state: 'not-inspected' as TemplateFileState }));
  const absentFiles = templates.map((t) => ({ name: t.fileName, state: 'absent' as TemplateFileState }));
  if (rootInfo.status !== 'OK' || rootInfo.path === null) {
    const status = rootInfo.status === 'INVALID' ? 'INVALID' : rootInfo.status === 'UNVERIFIED' ? 'UNVERIFIED' : 'UNAVAILABLE';
    return { ...base, path: rootInfo.path === null ? null : homePath(rootInfo.path, provider), status, reason: `Providers root: ${rootInfo.reason}`, templateFiles: notInspected };
  }
  const home = homePath(rootInfo.path, provider);
  const markerAbsent = { state: 'absent' as MarkerState, reason: 'No marker.' };
  // The home's own metadata only after the root passed; its contents only after the home itself passed.
  const v = guard.dir(home);
  if (v.state === 'absent') return { ...base, marker: markerAbsent, path: home, status: 'ABSENT', reason: 'The dedicated home does not exist yet.', templateFiles: absentFiles };
  if (v.state === 'link' || v.state === 'reparse-point') return { ...base, path: home, status: 'INVALID', reason: `The dedicated home is a ${v.state === 'link' ? 'symbolic link or junction' : 'reparse point (ReparsePoint attribute)'}; Boardroom does not follow links.`, templateFiles: notInspected };
  if (v.state === 'not-a-directory') return { ...base, path: home, status: 'INVALID', reason: 'A file exists where the dedicated home directory should be.', templateFiles: notInspected };
  if (v.state !== 'directory') return { ...base, path: home, status: 'UNVERIFIED', reason: `The dedicated home could not be verified, so nothing inside it was listed or read: ${v.reason}`, templateFiles: notInspected };
  const entries = listSorted(home);
  if (entries === null) return { ...base, path: home, status: 'INVALID', reason: 'The dedicated home could not be listed.', templateFiles: notInspected };
  const own = new Set([HOME_MARKER_FILE, ...templates.map((t) => t.fileName)]);
  const other = entries.filter((e) => !own.has(e)).length;
  if (entries.length === 0) return { ...base, marker: markerAbsent, path: home, status: 'EMPTY', reason: 'The dedicated home exists and is empty.', otherEntryCount: 0, templateFiles: absentFiles };
  if (!entries.includes(HOME_MARKER_FILE)) {
    return {
      ...base,
      marker: markerAbsent,
      path: home,
      status: 'FOREIGN',
      reason: 'The directory exists and holds content that Boardroom did not create (no Boardroom marker). Boardroom does not adopt unmarked, non-empty directories; nothing in it is read or changed.',
      otherEntryCount: entries.length,
      templateFiles: notInspected,
    };
  }
  const marker = validateMarker(readGuarded(guard, path.join(home, HOME_MARKER_FILE)), provider);
  if (marker.state !== 'valid' && marker.state !== 'template-set-mismatch') {
    return { ...base, marker, markerPresent: true, path: home, status: 'INVALID', reason: `Ownership marker ${marker.state}: ${marker.reason} Nothing in the directory is changed.`, otherEntryCount: other, templateFiles: notInspected };
  }
  const files = templates.map((t) => ({ name: t.fileName, state: templateFileState(guard, home, t.fileName, t.content, entries) }));
  const allMatch = files.every((f) => f.state === 'matches') && marker.state === 'valid';
  const otherNote = other > 0 ? ` ${other} other entr${other === 1 ? 'y' : 'ies'} present (for example a provider sign-in store); not inspected.` : '';
  return {
    ...base,
    marker,
    path: home,
    markerPresent: true,
    otherEntryCount: other,
    templateFiles: files,
    status: allMatch ? 'INITIALIZED' : 'MODIFIED',
    reason: allMatch
      ? `Initialized by Boardroom; isolation configuration matches template set ${templateSetId(provider)}.${otherNote}`
      : marker.state === 'template-set-mismatch'
        ? `Configuration drift: ${marker.reason}${otherNote}`
        : `Configuration drift: created by Boardroom, but an isolation file is missing, is not a regular file, or differs from the reviewed template. It is not overwritten.${otherNote}`,
  };
}

/**
 * The exact list of proposed file-system changes, and the conditions they
 * rely on. Computing it changes nothing.
 */
export function planInitialization(rootInfo: ProvidersRootInfo, homes: readonly HomeAssessment[], guard: FsGuard): InitPlan {
  const steps: InitStep[] = [];
  const blocked: InitPlan['blocked'] = [];
  const preconditions: DirectoryPrecondition[] = [];
  if (rootInfo.status !== 'OK' || rootInfo.path === null) {
    blocked.push({ provider: null, reason: `Providers root not usable: ${rootInfo.reason}` });
    return { root: rootInfo, steps, blocked, preconditions };
  }
  const root = rootInfo.path;
  const existingDir = (p: string, entries: boolean, provider: ReadinessProvider | null = null, markerHash: string | null = null): boolean => {
    if (guard.dir(p).state !== 'directory') return false;
    const id = dirIdentity(p);
    if (id === null) return false;
    const list = entries ? listSorted(p) : null;
    if (entries && list === null) return false;
    preconditions.push({ path: p, state: 'directory', identity: id, entries: list, markerHash, provider });
    return true;
  };
  const absent = (p: string, provider: ReadinessProvider | null = null): boolean => {
    if (guard.dir(p).state !== 'absent') return false;
    preconditions.push({ path: p, state: 'absent', identity: null, entries: null, markerHash: null, provider });
    return true;
  };

  // Shared folders: missing ancestors and the root itself.
  const firstToCreate = rootInfo.missingAncestors[0] ?? (rootInfo.exists ? null : root);
  if (firstToCreate !== null) {
    if (!existingDir(path.dirname(firstToCreate), false)) {
      blocked.push({ provider: null, reason: 'The existing parent of the Boardroom folders could not be identified.' });
      return { root: rootInfo, steps, blocked, preconditions };
    }
    for (const a of [...rootInfo.missingAncestors, ...(rootInfo.exists ? [] : [root])]) {
      if (!absent(a)) {
        blocked.push({ provider: null, reason: 'A Boardroom folder appeared during inspection; run the diagnostic again.' });
        return { root: rootInfo, steps: [], blocked, preconditions: [] };
      }
    }
  } else if (!existingDir(root, true)) {
    blocked.push({ provider: null, reason: 'The providers root could not be identified or listed.' });
    return { root: rootInfo, steps, blocked, preconditions };
  }
  for (const a of rootInfo.missingAncestors) steps.push({ action: 'create-directory', path: a, provider: null, reason: 'Boardroom folder (absent)' });
  if (!rootInfo.exists) steps.push({ action: 'create-directory', path: root, provider: null, reason: 'Providers root (absent)' });

  // 005B.2B: no working-directory step. The runtime work root is never created by initialization.

  for (const provider of READINESS_PROVIDERS) {
    const h = homes.find((x) => x.provider === provider);
    if (h === undefined) continue;
    const home = homePath(root, provider);
    const skipAll = (reason: string): void => {
      blocked.push({ provider, reason });
      steps.push({ action: 'skip', path: home, provider, reason: `Not touched (${reason.split(':')[0]}).` });
    };
    if (h.status === 'FOREIGN' || h.status === 'INVALID' || h.status === 'UNAVAILABLE' || h.status === 'UNVERIFIED') {
      skipAll(`${h.status}: ${h.reason}`);
      continue;
    }
    if (h.marker.state === 'template-set-mismatch') {
      skipAll(`TEMPLATE_SET_MISMATCH: ${h.marker.reason}`);
      continue;
    }
    // Record the condition the decision relies on; a contradiction blocks the provider.
    const markerPath = path.join(home, HOME_MARKER_FILE);
    const ok =
      h.status === 'ABSENT'
        ? absent(home, provider)
        : h.status === 'EMPTY'
          ? existingDir(home, true, provider) && preconditions.at(-1)?.entries?.length === 0
          : existingDir(home, true, provider, (() => {
              const t = readGuarded(guard, markerPath);
              return t === null ? null : shortHash(t);
            })()) && preconditions.at(-1)?.markerHash !== null;
    if (!ok) {
      skipAll('CHANGED: the home changed during inspection; run the diagnostic again.');
      continue;
    }
    if (h.status === 'ABSENT') steps.push({ action: 'create-directory', path: home, provider, reason: `Dedicated ${h.homeVariable} home (absent)` });
    const marker = markerContent(provider);
    if (h.status === 'ABSENT' || h.status === 'EMPTY') {
      steps.push({ action: 'create-file', path: markerPath, provider, reason: 'Boardroom ownership marker', template: 'boardroom-home-marker', bytes: Buffer.byteLength(marker), contentHash: shortHash(marker) });
    } else {
      steps.push({ action: 'keep', path: markerPath, provider, reason: 'Valid marker present; unchanged.' });
    }
    for (const t of TEMPLATES[provider]) {
      const p = path.join(home, t.fileName);
      const state = h.templateFiles.find((f) => f.name === t.fileName)?.state ?? 'absent';
      if (state === 'absent') steps.push({ action: 'create-file', path: p, provider, reason: t.description, template: t.id, bytes: Buffer.byteLength(t.content), contentHash: shortHash(t.content) });
      else if (state === 'matches') steps.push({ action: 'keep', path: p, provider, reason: 'Matches the reviewed template; unchanged.' });
      else steps.push({ action: 'skip', path: p, provider, reason: `Exists and ${state === 'differs' ? 'differs from the template' : 'is not a regular file'} (configuration drift). Not overwritten; review it by hand.` });
    }
  }
  return { root: rootInfo, steps, blocked, preconditions };
}

function contentFor(step: InitStep): string | null {
  if (step.provider === null) return null;
  if (step.template === 'boardroom-home-marker') return markerContent(step.provider);
  return TEMPLATES[step.provider].find((t) => t.id === step.template)?.content ?? null;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].sort();
  const y = [...b].sort();
  return x.every((v, i) => v === y[i]);
}

/** Re-check every recorded condition (F-009). Returns problems; empty means unchanged. */
export function revalidatePlan(plan: InitPlan): string[] {
  const problems: string[] = [];
  if (plan.root.status !== 'OK' || plan.root.path === null) return ['The providers root is not usable.'];
  for (const pc of plan.preconditions) {
    const st = lstatOrNull(pc.path);
    if (pc.state === 'absent') {
      if (st !== null) problems.push(`${pc.path}: now exists, but was absent when the plan was made.`);
      continue;
    }
    if (st === null) {
      problems.push(`${pc.path}: no longer exists.`);
      continue;
    }
    if (st.isSymbolicLink()) {
      problems.push(`${pc.path}: is now a symbolic link or junction.`);
      continue;
    }
    if (!st.isDirectory()) {
      problems.push(`${pc.path}: is no longer a directory.`);
      continue;
    }
    if (dirIdentity(pc.path) !== pc.identity) problems.push(`${pc.path}: was replaced by a different directory.`);
    if (pc.entries !== null) {
      const now = listSorted(pc.path);
      if (now === null || !sameList(now, pc.entries)) problems.push(`${pc.path}: its entries changed since inspection.`);
    }
    if (pc.markerHash !== null && pc.provider !== null) {
      const text = readOwnFile(path.join(pc.path, HOME_MARKER_FILE));
      if (text === null || shortHash(text) !== pc.markerHash || validateMarker(text, pc.provider).state !== 'valid') problems.push(`${pc.path}: its ownership marker changed or is no longer valid.`);
    }
  }
  const anchor = plan.preconditions.find((pc) => pc.state === 'directory');
  if (anchor !== undefined) {
    const lp = linkInAncestors(path.dirname(anchor.path));
    if (lp !== null) problems.push(lp);
  }
  for (const s of plan.steps) {
    if ((s.action === 'create-directory' || s.action === 'create-file') && lstatOrNull(s.path) !== null && !plan.preconditions.some((pc) => pc.path === s.path && pc.state === 'absent')) {
      problems.push(`${s.path}: already exists.`);
    }
  }
  return problems;
}

/**
 * Carry out a plan. Only 'create-directory' and 'create-file' steps change
 * anything.
 *
 * 1. Preflight: every recorded condition is re-checked; if anything changed
 *    since the plan was made, nothing is written.
 * 2. Before each write: the parent directory must be the same directory
 *    (identity) the plan recorded or that an earlier step created, must not
 *    be a link, must have no link among its ancestors, and must hold exactly
 *    the expected entries (the recorded ones plus those created by earlier
 *    steps). Template files are written only beside a valid marker.
 * 3. Directories are created one level at a time, files with the exclusive
 *    flag: an existing path is never replaced.
 * The first failure stops the whole initialization (fail closed); later
 * steps are not attempted. Nothing is ever deleted, including on failure.
 */
export function applyInitialization(plan: InitPlan): InitResult {
  const out: InitResult['steps'] = [];
  const done = (r: InitResult['steps'], preflight: InitResult['preflight']): InitResult => ({ preflight, steps: r, created: r.filter((s) => s.outcome === 'created').length, failed: r.filter((s) => s.outcome === 'failed').length });
  const problems = revalidatePlan(plan);
  if (problems.length > 0) {
    return done(
      plan.steps.map((s) => ({ ...s, outcome: 'not-attempted' as const, detail: 'Conditions changed since the preview; nothing was written. Run the diagnostic again.' })),
      { ok: false, problems },
    );
  }
  const known = new Map<string, { identity: string; entries: string[] | null }>();
  for (const pc of plan.preconditions) if (pc.state === 'directory' && pc.identity !== null) known.set(pc.path, { identity: pc.identity, entries: pc.entries === null ? null : [...pc.entries] });

  let stopped = false;
  const fail = (step: InitStep, detail: string): void => {
    stopped = true;
    out.push({ ...step, outcome: 'failed', detail });
  };
  for (const step of plan.steps) {
    if (stopped) {
      out.push({ ...step, outcome: 'not-attempted', detail: 'An earlier step failed; initialization stopped (fail closed).' });
      continue;
    }
    if (step.action === 'keep' || step.action === 'skip') {
      out.push({ ...step, outcome: step.action === 'keep' ? 'kept' : 'skipped', detail: step.reason });
      continue;
    }
    const parentPath = path.dirname(step.path);
    const name = path.basename(step.path);
    const expected = known.get(parentPath);
    if (expected === undefined) {
      fail(step, 'The parent directory is not covered by the plan.');
      continue;
    }
    if (dirIdentity(parentPath) !== expected.identity) {
      fail(step, 'The parent directory is missing, is a link, is not a directory, or was replaced since the plan was made.');
      continue;
    }
    const lp = linkInAncestors(parentPath);
    if (lp !== null) {
      fail(step, lp);
      continue;
    }
    if (expected.entries !== null) {
      const now = listSorted(parentPath);
      if (now === null || !sameList(now, expected.entries)) {
        fail(step, 'Unexpected files or directories appeared in the parent directory since the plan was made.');
        continue;
      }
    }
    if (step.action === 'create-file' && step.template !== 'boardroom-home-marker' && step.provider !== null) {
      if (validateMarker(readOwnFile(path.join(parentPath, HOME_MARKER_FILE)), step.provider).state !== 'valid') {
        fail(step, 'The ownership marker is missing or not valid; template files are written only beside a valid marker.');
        continue;
      }
    }
    if (step.action === 'create-directory') {
      try {
        fs.mkdirSync(step.path);
      } catch (e) {
        fail(step, (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'The directory appeared since the plan was made; it was not adopted.' : `Could not create the directory (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
        continue;
      }
      const id = dirIdentity(step.path);
      if (id === null) {
        fail(step, 'The new directory could not be verified after creation.');
        continue;
      }
      known.set(step.path, { identity: id, entries: [] });
      expected.entries?.push(name);
      out.push({ ...step, outcome: 'created', detail: 'Directory created.' });
      continue;
    }
    const content = contentFor(step);
    if (content === null) {
      fail(step, 'Unknown template.');
      continue;
    }
    try {
      fs.writeFileSync(step.path, content, { flag: 'wx', encoding: 'utf8' });
    } catch (e) {
      fail(step, (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'A file already existed; it was NOT overwritten.' : `Could not create the file (${(e as NodeJS.ErrnoException).code ?? 'error'}).`);
      continue;
    }
    expected.entries?.push(name);
    out.push({ ...step, outcome: 'created', detail: 'File created.' });
  }
  return done(out, { ok: true, problems: [] });
}
