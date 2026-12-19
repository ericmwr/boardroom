/**
 * Passive executable discovery for the readiness diagnostic.
 *
 * Finds every candidate for a provider command (PATH entries, npm launcher
 * targets, supported installation locations, an explicit path), classifies
 * each from file-system metadata and file headers, removes duplicates by
 * real path, and selects at most one native executable. Ambiguity is
 * reported, never resolved by guessing.
 *
 * Nothing is executed. Launcher files (.cmd/.ps1) are read only up to 8 KB
 * to find the path they point at; package manifests are read only for their
 * "version" field. Provider configuration is never read.
 */
import fs from 'node:fs';
import path from 'node:path';
import { classifyLauncher } from '../m0/resolve-executable.ts';
import type { EnvView } from './env-access.ts';
import type { FileProbeResult, MetadataProbe } from './metadata-probe.ts';
import { publisherFromSubject } from './metadata-probe.ts';
import { authorizationFor, computeExecutableIdentity } from './identity.ts';
import { knownLocations, PROVIDER_SPECS, type ProviderSpec } from './providers.ts';
import {
  fact,
  unavailable,
  type CandidateKind,
  type CandidateSource,
  type ExecutableAssessment,
  type ExecutableCandidate,
  type ApprovedExecutableIdentity,
  type ExecutableStatus,
  type InstallMethod,
  type ReadinessProvider,
  type SignatureInfo,
} from './types.ts';

export interface DiscoveryContext {
  platform: NodeJS.Platform;
  env: EnvView;
  explicitPath?: string;
}

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';
const LAUNCHER_READ_LIMIT = 8 * 1024;
const MANIFEST_READ_LIMIT = 256 * 1024;

function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function canonicalPath(p: string, platform: NodeJS.Platform): string {
  let real = p;
  try {
    real = fs.realpathSync.native(p);
  } catch {
    /* keep the given path */
  }
  return platform === 'win32' ? real.toLowerCase() : real;
}

/** Classify a file from its name and header only. Never executes it. */
export function classifyCandidate(file: string, platform: NodeJS.Platform): CandidateKind {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.js' || ext === '.cjs' || ext === '.mjs') return 'node-script';
  const c = classifyLauncher(file, platform);
  switch (c.kind) {
    case 'cmd':
      return 'cmd-launcher';
    case 'bat':
      return 'bat-launcher';
    case 'ps1':
      return 'ps1-launcher';
    case 'exe':
      return c.isShim === true ? 'redirect-shim' : 'native-exe';
    case 'native':
      return 'native-binary';
    case 'script':
      return 'script-launcher';
    default:
      return 'unknown';
  }
}

export function isUsableKind(kind: CandidateKind, platform: NodeJS.Platform): boolean {
  return platform === 'win32' ? kind === 'native-exe' : kind === 'native-binary';
}

function isLauncherKind(kind: CandidateKind): boolean {
  return kind === 'cmd-launcher' || kind === 'ps1-launcher' || kind === 'bat-launcher' || kind === 'node-script' || kind === 'script-launcher' || kind === 'redirect-shim';
}

function readHead(file: string, limit: number): string | null {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(limit);
      const n = fs.readSync(fd, buf, 0, limit, 0);
      return buf.subarray(0, n).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * The target an npm-style launcher points at, resolved against the launcher
 * directory. Recognizes the cmd-shim forms "%dp0%\..." / "%~dp0\..." and the
 * PowerShell form "$basedir/...". Returns null when no target is recognizable.
 */
export function launcherTarget(file: string): string | null {
  const text = readHead(file, LAUNCHER_READ_LIMIT);
  if (text === null) return null;
  const dir = path.dirname(file);
  const patterns = [/"%dp0%\\([^"\r\n]+?\.(?:exe|js|cjs|mjs))"/gi, /%~dp0\\?([^"\s\r\n]+?\.(?:exe|js|cjs|mjs))/gi, /\$basedir[\\/]([^"'\r\n]+?\.(?:exe|js|cjs|mjs))["']/gi];
  const found: string[] = [];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const rel = m[1];
      if (rel === undefined) continue;
      const parts = rel.split(/[\\/]+/).filter((s) => s.length > 0 && s !== '.');
      // The Node runtime that a node-script launcher may use is not the target.
      if (parts.includes('..') || (parts.length === 1 && parts[0]!.toLowerCase() === 'node.exe')) continue;
      const full = path.join(dir, ...parts);
      if (!found.includes(full)) found.push(full);
    }
  }
  return found.find((f) => isFile(f)) ?? found[0] ?? null;
}

/** PATH matches for a command, in search order. */
export function pathMatches(command: string, platform: NodeJS.Platform, env: EnvView): string[] {
  const pathValue = env.get('PATH') ?? '';
  const delimiter = platform === 'win32' ? ';' : ':';
  const exts =
    platform === 'win32'
      ? [...(env.get('PATHEXT') ?? DEFAULT_PATHEXT).split(';').map((e) => e.trim().toLowerCase()).filter((e) => e.length > 0), '.ps1']
      : [''];
  const out: string[] = [];
  for (const raw of pathValue.split(delimiter)) {
    const dir = raw.trim().replace(/^"(.*)"$/, '$1');
    if (dir.length === 0 || !path.isAbsolute(dir)) continue;
    for (const ext of exts) {
      const full = path.join(dir, command + ext);
      if (!isFile(full) || out.includes(full)) continue;
      if (platform !== 'win32') {
        try {
          fs.accessSync(full, fs.constants.X_OK);
        } catch {
          continue;
        }
      }
      out.push(full);
    }
  }
  return out;
}

/** Version from the package manifest of the npm package that contains the file ("version" field only). */
export function npmPackageVersion(file: string): { version: string; packageName: string } | null {
  const parts = file.split(/[\\/]+/);
  const idx = parts.lastIndexOf('node_modules');
  if (idx < 0 || idx + 1 >= parts.length) return null;
  const scoped = parts[idx + 1]!.startsWith('@');
  const end = idx + (scoped ? 3 : 2);
  if (end > parts.length) return null;
  const pkgDir = parts.slice(0, end).join(path.sep);
  const manifest = path.join(pkgDir.length === 0 ? path.sep : pkgDir, 'package.json');
  try {
    if (fs.statSync(manifest).size > MANIFEST_READ_LIMIT) return null;
    const json = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version?: unknown; name?: unknown };
    if (typeof json.version !== 'string' || !/^\d+\.\d+\.\d+[\w.+-]*$/.test(json.version)) return null;
    return { version: json.version.slice(0, 64), packageName: typeof json.name === 'string' ? json.name.slice(0, 80) : parts.slice(idx + 1, end).join('/') };
  } catch {
    return null;
  }
}

function pathVersion(file: string): string | null {
  const m = /[\\/](?:versions?|v)[\\/]v?(\d+\.\d+\.\d+(?:[-+][\w.]+)?)(?:[\\/]|$)/i.exec(file) ?? /[\\/][a-z-]+[-@](\d+\.\d+\.\d+)(?:[\\/]|$)/i.exec(file);
  return m?.[1] ?? null;
}

function installMethodFor(file: string, fallback: InstallMethod): InstallMethod {
  const lower = file.toLowerCase().replace(/\\/g, '/');
  if (lower.includes('/node_modules/') || /\/npm\/[^/]+$/.test(lower)) return 'npm';
  if (lower.includes('/microsoft/winget/')) return 'winget';
  if (lower.includes('/.grok/bin/')) return 'grok-installer';
  if (lower.includes('/.local/bin/')) return 'native-installer';
  return fallback;
}

const NO_SIGNATURE: SignatureInfo = { status: null, publisher: null, timestamped: null, basis: 'unavailable', source: 'not probed' };

interface Draft {
  path: string;
  canonical: string;
  sources: Set<CandidateSource>;
  locations: string[];
  installMethod: InstallMethod;
}

/** Collect, classify and de-duplicate candidates. No metadata probe yet. */
export function collectCandidates(provider: ReadinessProvider, ctx: DiscoveryContext): { candidates: ExecutableCandidate[]; pathMatches: string[] } {
  const spec = PROVIDER_SPECS[provider];
  const drafts = new Map<string, Draft>();
  const add = (p: string, source: CandidateSource, location: string, method: InstallMethod): void => {
    if (!isFile(p)) return;
    const canonical = canonicalPath(p, ctx.platform);
    const existing = drafts.get(canonical);
    if (existing !== undefined) {
      existing.sources.add(source);
      if (!existing.locations.includes(location)) existing.locations.push(location);
      if (existing.installMethod === 'unknown') existing.installMethod = method;
      return;
    }
    drafts.set(canonical, { path: p, canonical, sources: new Set([source]), locations: [location], installMethod: method });
  };

  if (ctx.explicitPath !== undefined && path.isAbsolute(ctx.explicitPath)) add(ctx.explicitPath, 'explicit', 'explicit path given with --exe', 'explicit');

  const matches = pathMatches(spec.command, ctx.platform, ctx.env);
  const launcherDirs = new Set<string>();
  matches.forEach((m, i) => {
    add(m, 'path', `PATH match ${i + 1}`, installMethodFor(m, 'unknown'));
    const kind = classifyCandidate(m, ctx.platform);
    if (kind === 'cmd-launcher' || kind === 'ps1-launcher' || kind === 'bat-launcher') {
      launcherDirs.add(path.dirname(m));
      const t = launcherTarget(m);
      if (t !== null) add(t, 'launcher-target', `target of launcher ${path.basename(m)}`, installMethodFor(t, 'unknown'));
    }
  });
  // npm layout relative to each folder that holds an npm launcher (that folder is the npm prefix).
  for (const dir of launcherDirs) {
    for (const rel of spec.npmNativeRelativePaths) add(path.join(dir, rel), 'known-location', 'npm package next to a PATH launcher', 'npm');
  }
  for (const loc of knownLocations(provider, ctx.platform, ctx.env)) add(loc.path, 'known-location', `${loc.label} [${loc.basis}]`, loc.installMethod);

  const candidates: ExecutableCandidate[] = [];
  for (const d of drafts.values()) {
    const kind = classifyCandidate(d.path, ctx.platform);
    let sizeBytes: number | null = null;
    let modified: string | null = null;
    try {
      const st = fs.statSync(d.path);
      sizeBytes = st.size;
      modified = st.mtime.toISOString().slice(0, 10);
    } catch {
      /* metadata unavailable */
    }
    const pkg = npmPackageVersion(d.path);
    const pv = pathVersion(d.path);
    const version = pkg !== null ? fact(pkg.version, 'confirmed', `npm package manifest (${pkg.packageName})`) : pv !== null ? fact(pv, 'inferred', 'install path') : unavailable<string>('no safe metadata yet');
    candidates.push({
      path: d.path,
      canonical: d.canonical,
      sources: [...d.sources].sort(),
      locations: d.locations,
      kind,
      usable: isUsableKind(kind, ctx.platform),
      installMethod: d.installMethod === 'unknown' ? installMethodFor(d.path, 'unknown') : d.installMethod,
      sizeBytes,
      modified,
      launcherTarget: kind === 'cmd-launcher' || kind === 'ps1-launcher' || kind === 'bat-launcher' ? launcherTarget(d.path) : null,
      signature: NO_SIGNATURE,
      version,
      fileMetadata: null,
      identity: null,
      executed: false,
    });
  }
  return { candidates, pathMatches: matches };
}

/** Apply probe results to a candidate (signature, version resource). */
export function applyProbe(c: ExecutableCandidate, r: FileProbeResult | null, probeName: string): ExecutableCandidate {
  if (r === null) return { ...c, signature: { ...NO_SIGNATURE, source: `${probeName}: no result` } };
  const signature: SignatureInfo =
    r.signatureStatus === null
      ? { status: null, publisher: null, timestamped: null, basis: 'unavailable', source: 'Get-AuthenticodeSignature returned no status' }
      : { status: r.signatureStatus, publisher: publisherFromSubject(r.signerSubject), timestamped: r.timestamped, basis: 'confirmed', source: 'Get-AuthenticodeSignature (file not executed)' };
  const fileMetadata = { companyName: r.companyName, productName: r.productName, fileVersion: r.fileVersion, productVersion: r.productVersion, originalFilename: r.originalFilename };
  const resourceVersion = r.productVersion ?? r.fileVersion;
  const version =
    c.version.basis === 'confirmed'
      ? c.version
      : resourceVersion !== null
        ? fact(resourceVersion, 'confirmed', 'file version resource (file not executed)')
        : c.version;
  return { ...c, signature, fileMetadata, version };
}

const REJECTING_SIGNATURE_STATUSES = new Set(['HashMismatch', 'NotTrusted', 'Incompatible']);

/** Signature verdict for a native executable. */
export function signatureVerdict(spec: ProviderSpec, sig: SignatureInfo): { status: Extract<ExecutableStatus, 'NATIVE_REJECTED' | 'NATIVE_UNVERIFIED' | 'NATIVE_VERIFIED'>; reason: string } {
  if (sig.status === null) return { status: 'NATIVE_UNVERIFIED', reason: 'Signature could not be read (no metadata probe on this platform, or the probe failed).' };
  if (REJECTING_SIGNATURE_STATUSES.has(sig.status)) return { status: 'NATIVE_REJECTED', reason: `Authenticode status is ${sig.status}.` };
  const expected = spec.expectedPublishers;
  if (sig.status === 'Valid') {
    if (expected.length === 0) {
      return { status: 'NATIVE_UNVERIFIED', reason: `Valid signature by "${sig.publisher ?? 'unknown'}", but ${spec.displayName} documents no publisher to compare with. Eric must confirm the publisher.` };
    }
    if (sig.publisher !== null && expected.includes(sig.publisher)) return { status: 'NATIVE_VERIFIED', reason: `Valid signature by the documented publisher "${sig.publisher}".` };
    return { status: 'NATIVE_REJECTED', reason: `Valid signature, but the publisher "${sig.publisher ?? 'unknown'}" is not the documented publisher (${expected.join(', ')}).` };
  }
  if (sig.status === 'NotSigned' && expected.length > 0) return { status: 'NATIVE_REJECTED', reason: `Not signed, although ${spec.displayName} documents signed binaries (${expected.join(', ')}).` };
  return { status: 'NATIVE_UNVERIFIED', reason: `Authenticode status is ${sig.status}.` };
}

/** Full discovery for one provider: collect, probe usable/native-looking files, select. */
export async function discoverExecutable(provider: ReadinessProvider, ctx: DiscoveryContext, probe: MetadataProbe): Promise<ExecutableAssessment> {
  const spec = PROVIDER_SPECS[provider];
  const { candidates: raw, pathMatches: matches } = collectCandidates(provider, ctx);
  const toProbe = raw.filter((c) => c.kind === 'native-exe' || c.kind === 'redirect-shim');
  const probed = toProbe.length > 0 && probe.available ? await probe.probe(toProbe.map((c) => c.path)) : null;
  const candidates = raw.map((c) => {
    const i = toProbe.indexOf(c);
    if (i < 0) return c;
    return applyProbe(c, probed?.files[i] ?? null, probe.name);
  });
  return selectExecutable(spec, ctx, candidates.map(withIdentity), matches);
}

/** Add the content identity (SHA-256) to a usable native candidate. Reads the file; never executes it. */
export function withIdentity(c: ExecutableCandidate): ExecutableCandidate {
  return c.usable && c.identity === null ? { ...c, identity: computeExecutableIdentity(c.path) } : c;
}

/**
 * Select at most one native executable, then attach the selected file's
 * content identity and the (always negative) execution authorization. The
 * publisher verdict (status) and the content identity stay separate fields.
 */
export function selectExecutable(spec: ProviderSpec, ctx: DiscoveryContext, candidates: ExecutableCandidate[], matches: string[], approved?: readonly ApprovedExecutableIdentity[]): ExecutableAssessment {
  const sel = selectBase(spec, ctx, candidates, matches);
  const chosen = sel.selected === null ? null : (candidates.find((c) => c.path === sel.selected) ?? null);
  const identity = chosen === null ? null : (chosen.identity ?? computeExecutableIdentity(chosen.path));
  return { ...sel, identity, authorization: authorizationFor(spec.id, identity, approved) };
}

function selectBase(spec: ProviderSpec, ctx: DiscoveryContext, candidates: ExecutableCandidate[], matches: string[]): Omit<ExecutableAssessment, 'identity' | 'authorization'> {
  const base = { provider: spec.id, candidates, pathMatches: matches };
  const conflicts: string[] = [];
  const usable = candidates.filter((c) => c.usable);
  const methods = [...new Set(usable.map((c) => c.installMethod))];
  if (usable.length > 1) conflicts.push(`${usable.length} different native executables were found (${methods.join(', ')}). Boardroom will not choose between them automatically.`);
  else if (methods.length > 1) conflicts.push(`Installations by more than one method were found (${methods.join(', ')}).`);
  const first = matches[0];
  if (first !== undefined) {
    const firstKind = classifyCandidate(first, ctx.platform);
    if (!isUsableKind(firstKind, ctx.platform) && usable.length > 0) {
      conflicts.push(`Your terminal finds the ${firstKind} first on PATH. Boardroom never uses PATH or launchers; it would use the native executable by absolute path. Your own command keeps working unchanged.`);
    }
  }

  if (ctx.explicitPath !== undefined) {
    if (!path.isAbsolute(ctx.explicitPath)) return { ...base, conflicts, status: 'EXPLICIT_INVALID', selected: null, selectionReason: 'The explicit path is not absolute.' };
    const canonical = canonicalPath(ctx.explicitPath, ctx.platform);
    const c = candidates.find((x) => x.canonical === canonical);
    if (c === undefined) return { ...base, conflicts, status: 'EXPLICIT_INVALID', selected: null, selectionReason: 'The explicit path does not name an existing file.' };
    if (!c.usable) return { ...base, conflicts, status: 'EXPLICIT_INVALID', selected: null, selectionReason: `The explicit path is a ${c.kind}, not a native executable. Nothing else is chosen instead.` };
    const v = signatureVerdict(spec, c.signature);
    return { ...base, conflicts, status: v.status, selected: c.path, selectionReason: `Explicit path selected. ${v.reason}` };
  }
  if (candidates.length === 0) return { ...base, conflicts, status: 'NOT_FOUND', selected: null, selectionReason: `No ${spec.command} executable or launcher was found on PATH or in the supported installation locations.` };
  if (usable.length === 0) {
    const launchers = candidates.filter((c) => isLauncherKind(c.kind));
    if (launchers.length > 0) {
      return { ...base, conflicts, status: 'LAUNCHER_ONLY', selected: null, selectionReason: `Only launcher(s) were found (${[...new Set(launchers.map((c) => c.kind))].join(', ')}) and no native executable behind them. Boardroom never starts a provider through a launcher or shell.` };
    }
    return { ...base, conflicts, status: 'UNSUPPORTED', selected: null, selectionReason: 'Files were found, but none is a recognizable native executable.' };
  }
  if (usable.length > 1) {
    return { ...base, conflicts, status: 'AMBIGUOUS', selected: null, selectionReason: `${usable.length} native executables were found. Choose one and pass it with --exe ${spec.id}=<absolute path> (or remove the unwanted installation yourself).` };
  }
  const only = usable[0]!;
  const v = signatureVerdict(spec, only.signature);
  return { ...base, conflicts, status: v.status, selected: only.path, selectionReason: `Single native executable found (${only.locations.join('; ')}). ${v.reason}` };
}
