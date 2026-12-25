/**
 * Dedicated provider homes: read-only inspection. Creating a home is the
 * separate module home-init.ts (Assignment 010A).
 *
 * Default root: %LOCALAPPDATA%\Boardroom\providers\{codex,claude,grok}.
 *
 * Rules:
 * - Nothing here creates, changes or deletes anything.
 * - Only Boardroom's own files (marker and templates) are ever opened, and
 *   only inside a home carrying Boardroom's marker. Other entries (for
 *   example a sign-in store created later by the provider) are counted,
 *   never named, read or copied.
 * - The root must lie outside the Git repository and outside any Git work
 *   tree, and outside the personal provider homes.
 * - 004B.2: no existing ancestor of the root may be a link or junction; the
 *   ownership marker is validated field by field (F-008). The marker is an
 *   organizational safeguard, not a security boundary.
 * - 005B.2B (ADR-007): contract D of a home is read by the readiness probe
 *   and never repaired.
 * - 005B.2C (Architect finding A-019-03): every inspection runs after the
 *   single readiness probe and through the ordered guard (fs-guard.ts). A
 *   component's own metadata is taken only after its parent passed every
 *   reparse-point detection; a home is listed, and its marker and templates
 *   are read, only once the home itself passed. On Windows, without a usable
 *   probe answer, the root or home is UNVERIFIED and nothing inside it is
 *   inspected. Marker and template reads are verified reads (same device
 *   and file ID before and after opening).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EnvView } from './env-access.ts';
import { componentsOf, FsGuard, NATIVE_VERIFIED_READ_IO, readVerifiedFile, type ProbeNode, type ProbeTarget } from './fs-guard.ts';
import type { SecurityProbeResult } from './metadata-probe.ts';
import { PROVIDER_SPECS } from './providers.ts';
import { HOME_MARKER_FILE, MARKER_KEYS, MARKER_SCHEMA, MARKER_SCHEMA_VERSION, shortHash, templateSetHash, templateSetId, TEMPLATES } from './templates.ts';
import {
  READINESS_PROVIDERS,
  type HomeAssessment,
  type HomePrivacyReport,
  type MarkerState,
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
  return { path: root, source, status: 'OK', reason: exists ? 'Exists.' : 'Does not exist yet.', exists, missingAncestors: missing.filter((m) => m !== root) };
}

export function homePath(root: string, provider: ReadinessProvider): string {
  return path.join(root, provider);
}

/** Inspection: a verified read through the guard (A-019-03). */
function readGuarded(guard: FsGuard, p: string): string | null {
  return readVerifiedFile(guard, p, OWN_FILE_READ_LIMIT, NATIVE_VERIFIED_READ_IO).text;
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
