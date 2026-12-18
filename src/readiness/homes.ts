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
 */
import fs from 'node:fs';
import path from 'node:path';
import type { EnvView } from './env-access.ts';
import { PROVIDER_SPECS } from './providers.ts';
import { HOME_MARKER_FILE, markerContent, shortHash, TEMPLATES } from './templates.ts';
import {
  READINESS_PROVIDERS,
  type HomeAssessment,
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

export function resolveProvidersRoot(o: RootOptions): ProvidersRootInfo {
  const source: ProvidersRootInfo['source'] = o.override !== undefined ? 'override' : 'default';
  const root = o.override ?? defaultProvidersRoot(o.platform, o.env, o.homeDir);
  const invalid = (reason: string, p: string | null = root): ProvidersRootInfo => ({ path: p, source, status: 'INVALID', reason, exists: p !== null && lstatOrNull(p) !== null, missingAncestors: [] });
  if (root === null) return { path: null, source, status: 'UNAVAILABLE', reason: 'LOCALAPPDATA is not set, so the default location cannot be determined.', exists: false, missingAncestors: [] };
  if (!path.isAbsolute(root)) return invalid('The providers root must be an absolute path.');
  if (isWithin(root, o.repoRoot, o.platform) || isWithin(o.repoRoot, root, o.platform)) return invalid('The providers root must lie outside the Boardroom Git repository.');
  for (const personal of ['.claude', '.codex', '.grok', '.claude.json']) {
    if (isWithin(root, path.join(o.homeDir, personal), o.platform)) return invalid(`The providers root must not lie inside a personal provider location (~/${personal}).`);
  }
  // Walk up to the nearest existing ancestor: nothing on the way may be a link, and at most two levels may be missing.
  const missing: string[] = [];
  let cur = root;
  for (;;) {
    const st = lstatOrNull(cur);
    if (st !== null) {
      if (st.isSymbolicLink()) return invalid('The providers root or one of its parents is a symbolic link or junction; Boardroom does not follow links.');
      if (!st.isDirectory()) return invalid('The providers root or one of its parents exists but is not a directory.');
      break;
    }
    missing.unshift(cur);
    if (missing.length > MAX_MISSING_ANCESTORS + 1) return invalid('Too many missing parent directories; the location looks wrong.');
    const parent = path.dirname(cur);
    if (parent === cur) return invalid('No existing parent directory was found.');
    cur = parent;
  }
  const git = enclosingGitTree(cur);
  if (git !== null) return invalid('The providers root lies inside a Git work tree; it must stay outside every repository.');
  const exists = missing.length === 0;
  return { path: root, source, status: 'OK', reason: exists ? 'Exists.' : 'Does not exist yet (initialization would create it).', exists, missingAncestors: missing.filter((m) => m !== root) };
}

export function homePath(root: string, provider: ReadinessProvider): string {
  return path.join(root, provider);
}

function readOwnFile(p: string): string | null {
  try {
    const st = fs.lstatSync(p);
    if (!st.isFile() || st.size > OWN_FILE_READ_LIMIT) return null;
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

/** True when the marker file is Boardroom's marker for this provider. */
function isOwnMarker(p: string, provider: ReadinessProvider): boolean {
  const text = readOwnFile(p);
  if (text === null) return false;
  try {
    const j = JSON.parse(text) as { boardroom?: unknown; provider?: unknown };
    return j.boardroom === 'provider-home' && j.provider === provider;
  } catch {
    return false;
  }
}

/** Read-only inspection of one dedicated home. */
export function inspectHome(rootInfo: ProvidersRootInfo, provider: ReadinessProvider): HomeAssessment {
  const spec = PROVIDER_SPECS[provider];
  const templates = TEMPLATES[provider];
  const base = { provider, homeVariable: spec.homeVariable, markerPresent: false, otherEntryCount: null as number | null };
  const notInspected = templates.map((t) => ({ name: t.fileName, state: 'not-inspected' as TemplateFileState }));
  if (rootInfo.status !== 'OK' || rootInfo.path === null) {
    return { ...base, path: rootInfo.path === null ? null : homePath(rootInfo.path, provider), status: rootInfo.status === 'INVALID' ? 'INVALID' : 'UNAVAILABLE', reason: `Providers root: ${rootInfo.reason}`, templateFiles: notInspected };
  }
  const home = homePath(rootInfo.path, provider);
  const st = lstatOrNull(home);
  if (st === null) return { ...base, path: home, status: 'ABSENT', reason: 'The dedicated home does not exist yet.', templateFiles: templates.map((t) => ({ name: t.fileName, state: 'absent' })) };
  if (st.isSymbolicLink()) return { ...base, path: home, status: 'INVALID', reason: 'The dedicated home is a symbolic link or junction; Boardroom does not follow links.', templateFiles: notInspected };
  if (!st.isDirectory()) return { ...base, path: home, status: 'INVALID', reason: 'A file exists where the dedicated home directory should be.', templateFiles: notInspected };
  let entries: string[];
  try {
    entries = fs.readdirSync(home);
  } catch {
    return { ...base, path: home, status: 'INVALID', reason: 'The dedicated home could not be listed.', templateFiles: notInspected };
  }
  const own = new Set([HOME_MARKER_FILE, ...templates.map((t) => t.fileName)]);
  const other = entries.filter((e) => !own.has(e)).length;
  if (entries.length === 0) return { ...base, path: home, status: 'EMPTY', reason: 'The dedicated home exists and is empty.', otherEntryCount: 0, templateFiles: templates.map((t) => ({ name: t.fileName, state: 'absent' })) };
  const markerPath = path.join(home, HOME_MARKER_FILE);
  if (!entries.includes(HOME_MARKER_FILE) || !isOwnMarker(markerPath, provider)) {
    return {
      ...base,
      path: home,
      status: 'FOREIGN',
      reason: 'The directory exists and holds content that Boardroom did not create (no Boardroom marker). Nothing in it is read or changed.',
      otherEntryCount: entries.length,
      templateFiles: notInspected,
    };
  }
  const files = templates.map((t) => {
    const p = path.join(home, t.fileName);
    if (!entries.includes(t.fileName)) return { name: t.fileName, state: 'absent' as TemplateFileState };
    const text = readOwnFile(p);
    return { name: t.fileName, state: (text !== null && shortHash(text) === shortHash(t.content) ? 'matches' : 'differs') as TemplateFileState };
  });
  const allMatch = files.every((f) => f.state === 'matches');
  return {
    ...base,
    path: home,
    markerPresent: true,
    otherEntryCount: other,
    templateFiles: files,
    status: allMatch ? 'INITIALIZED' : 'MODIFIED',
    reason: allMatch
      ? `Initialized by Boardroom; isolation configuration matches template ${TEMPLATES[provider].map((t) => t.id).join(', ')}.${other > 0 ? ` ${other} other entr${other === 1 ? 'y' : 'ies'} present (for example a provider sign-in store); not inspected.` : ''}`
      : 'Created by Boardroom, but the isolation configuration is missing or differs from the reviewed template. It is not overwritten.',
  };
}

/** The exact list of proposed file-system changes. Computing it changes nothing. */
export function planInitialization(rootInfo: ProvidersRootInfo, homes: readonly HomeAssessment[]): InitPlan {
  const steps: InitStep[] = [];
  const blocked: InitPlan['blocked'] = [];
  if (rootInfo.status !== 'OK' || rootInfo.path === null) {
    blocked.push({ provider: null, reason: `Providers root not usable: ${rootInfo.reason}` });
    return { root: rootInfo, steps, blocked };
  }
  const root = rootInfo.path;
  for (const a of rootInfo.missingAncestors) steps.push({ action: 'create-directory', path: a, provider: null, reason: 'Boardroom folder (absent)' });
  if (!rootInfo.exists) steps.push({ action: 'create-directory', path: root, provider: null, reason: 'Providers root (absent)' });
  for (const provider of READINESS_PROVIDERS) {
    const h = homes.find((x) => x.provider === provider);
    if (h === undefined) continue;
    const home = homePath(root, provider);
    if (h.status === 'FOREIGN' || h.status === 'INVALID' || h.status === 'UNAVAILABLE') {
      blocked.push({ provider, reason: `${h.status}: ${h.reason}` });
      steps.push({ action: 'skip', path: home, provider, reason: `Not touched (${h.status}).` });
      continue;
    }
    if (h.status === 'ABSENT') steps.push({ action: 'create-directory', path: home, provider, reason: `Dedicated ${h.homeVariable} home (absent)` });
    const marker = markerContent(provider);
    if (h.status === 'ABSENT' || h.status === 'EMPTY') {
      steps.push({ action: 'create-file', path: path.join(home, HOME_MARKER_FILE), provider, reason: 'Boardroom ownership marker', template: 'boardroom-home-marker', bytes: Buffer.byteLength(marker), contentHash: shortHash(marker) });
    } else {
      steps.push({ action: 'keep', path: path.join(home, HOME_MARKER_FILE), provider, reason: 'Marker present; unchanged.' });
    }
    for (const t of TEMPLATES[provider]) {
      const p = path.join(home, t.fileName);
      const state = h.templateFiles.find((f) => f.name === t.fileName)?.state ?? 'absent';
      if (state === 'absent') steps.push({ action: 'create-file', path: p, provider, reason: t.description, template: t.id, bytes: Buffer.byteLength(t.content), contentHash: shortHash(t.content) });
      else if (state === 'matches') steps.push({ action: 'keep', path: p, provider, reason: 'Matches the reviewed template; unchanged.' });
      else steps.push({ action: 'skip', path: p, provider, reason: 'Exists and differs from the template. Not overwritten; review it by hand.' });
    }
  }
  return { root: rootInfo, steps, blocked };
}

function contentFor(step: InitStep): string | null {
  if (step.provider === null) return null;
  if (step.template === 'boardroom-home-marker') return markerContent(step.provider);
  return TEMPLATES[step.provider].find((t) => t.id === step.template)?.content ?? null;
}

/**
 * Carry out a plan. Only 'create-directory' and 'create-file' steps change
 * anything, and each re-checks the file system first: an existing path is
 * reported and left alone, a link is refused, a file is created with the
 * exclusive flag so it can never replace an existing one.
 */
export function applyInitialization(plan: InitPlan): InitResult {
  const out: InitResult['steps'] = [];
  const failedProviders = new Set<ReadinessProvider | 'root'>();
  for (const step of plan.steps) {
    const key = step.provider ?? 'root';
    if (failedProviders.has(key) || (step.provider !== null && failedProviders.has('root'))) {
      out.push({ ...step, outcome: 'not-attempted', detail: 'An earlier step for this location failed.' });
      continue;
    }
    if (step.action === 'keep' || step.action === 'skip') {
      out.push({ ...step, outcome: step.action === 'keep' ? 'kept' : 'skipped', detail: step.reason });
      continue;
    }
    const parent = lstatOrNull(path.dirname(step.path));
    if (parent === null || parent.isSymbolicLink() || !parent.isDirectory()) {
      failedProviders.add(key);
      out.push({ ...step, outcome: 'failed', detail: 'The parent directory is missing, is a link, or is not a directory.' });
      continue;
    }
    if (step.action === 'create-directory') {
      try {
        fs.mkdirSync(step.path);
        out.push({ ...step, outcome: 'created', detail: 'Directory created.' });
      } catch (e) {
        const st = lstatOrNull(step.path);
        if ((e as NodeJS.ErrnoException).code === 'EEXIST' && st !== null && st.isDirectory() && !st.isSymbolicLink()) {
          out.push({ ...step, outcome: 'already-exists', detail: 'Directory already existed; left unchanged.' });
        } else {
          failedProviders.add(key);
          out.push({ ...step, outcome: 'failed', detail: `Could not create the directory (${(e as NodeJS.ErrnoException).code ?? 'error'}).` });
        }
      }
      continue;
    }
    const content = contentFor(step);
    if (content === null) {
      failedProviders.add(key);
      out.push({ ...step, outcome: 'failed', detail: 'Unknown template.' });
      continue;
    }
    try {
      fs.writeFileSync(step.path, content, { flag: 'wx', encoding: 'utf8' });
      out.push({ ...step, outcome: 'created', detail: 'File created.' });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') out.push({ ...step, outcome: 'already-exists', detail: 'A file already existed; it was NOT overwritten.' });
      else {
        failedProviders.add(key);
        out.push({ ...step, outcome: 'failed', detail: `Could not create the file (${(e as NodeJS.ErrnoException).code ?? 'error'}).` });
      }
    }
  }
  return { steps: out, created: out.filter((s) => s.outcome === 'created').length, failed: out.filter((s) => s.outcome === 'failed').length };
}
