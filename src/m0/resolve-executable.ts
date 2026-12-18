/**
 * Fixed executable resolution (proposal section 7.2, test T1).
 *
 * Resolution never executes anything. It looks at file-system metadata and,
 * to classify the launcher kind, reads at most the first 4 bytes of the file
 * (binary header or "#!" marker). It never reads provider configuration.
 */
import fs from 'node:fs';
import nodePath from 'node:path';
import type { LauncherKind, ResolvedExecutable } from './types.ts';

export interface ResolveOptions {
  /** Explicit configured path. Must be absolute; wins over PATH search. */
  explicitPath?: string;
  platform?: NodeJS.Platform;
  /** PATH value to search. Defaults to the current process PATH. */
  pathValue?: string;
  /** PATHEXT value (Windows). Defaults to the process value or a safe default. */
  pathExt?: string;
  /** PATH list delimiter. Defaults to ';' on win32 and ':' elsewhere. */
  pathDelimiter?: string;
}

const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';

function readHeader(file: string): Buffer {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4);
    const n = fs.readSync(fd, buf, 0, 4, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

const MACHO_MAGICS = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe']);

/** Classify a file that exists. Never executes it. */
export function classifyLauncher(file: string, platform: NodeJS.Platform): { kind: LauncherKind; isShim: boolean | 'unknown' } {
  const ext = nodePath.extname(file).toLowerCase();
  if (platform === 'win32') {
    if (ext === '.cmd') return { kind: 'cmd', isShim: true };
    if (ext === '.bat') return { kind: 'bat', isShim: true };
    if (ext === '.ps1') return { kind: 'ps1', isShim: true };
    if (ext === '.exe' || ext === '.com') {
      let header: Buffer;
      try {
        header = readHeader(file);
      } catch {
        return { kind: 'other', isShim: 'unknown' };
      }
      if (header.length >= 2 && header[0] === 0x4d && header[1] === 0x5a) {
        // Some package managers (for example Scoop) place a "<name>.shim" file
        // next to a small redirecting .exe. That is the only shim we can identify.
        const shimSidecar = file.slice(0, -ext.length) + '.shim';
        return { kind: 'exe', isShim: fs.existsSync(shimSidecar) ? true : 'unknown' };
      }
      return { kind: 'other', isShim: 'unknown' };
    }
    return { kind: 'other', isShim: 'unknown' };
  }
  let header: Buffer;
  try {
    header = readHeader(file);
  } catch {
    return { kind: 'other', isShim: 'unknown' };
  }
  if (header.length >= 2 && header[0] === 0x23 && header[1] === 0x21) return { kind: 'script', isShim: true };
  if (header.length >= 4 && header[0] === 0x7f && header.subarray(1, 4).toString('latin1') === 'ELF') {
    return { kind: 'native', isShim: false };
  }
  if (header.length >= 4 && MACHO_MAGICS.has(header.toString('hex'))) return { kind: 'native', isShim: false };
  return { kind: 'other', isShim: 'unknown' };
}

function isRunnableFile(file: string, platform: NodeJS.Platform): boolean {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return false;
    if (platform === 'win32') return true;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function candidateNames(name: string, platform: NodeJS.Platform, pathExt: string): string[] {
  if (platform !== 'win32') return [name];
  const exts = pathExt
    .split(';')
    .map((e) => e.trim())
    .filter((e) => e.length > 0);
  // PowerShell script shims are not in PATHEXT but npm creates them; list them
  // so diagnostics can report them (they are never dispatched).
  const withPs1 = [...exts, '.PS1'];
  const lower = name.toLowerCase();
  const already = withPs1.some((e) => lower.endsWith(e.toLowerCase()));
  return already ? [name] : withPs1.map((e) => name + e.toLowerCase());
}

/** Launcher kinds that may be dispatched with shell: false on this platform. */
export function isDispatchableKind(kind: LauncherKind, platform: NodeJS.Platform): boolean {
  if (platform === 'win32') return kind === 'exe';
  return kind === 'native' || kind === 'script';
}

export function resolveExecutable(name: string, options: ResolveOptions = {}): ResolvedExecutable {
  const platform = options.platform ?? process.platform;
  // Directory entries are always interpreted with the host path rules,
  // because they are checked against the host file system. (A separate path
  // module option was removed in 002.3: a POSIX module given native Windows
  // directories rejected every entry as relative and reported "missing".)
  const p = nodePath;
  const delimiter = options.pathDelimiter ?? (platform === 'win32' ? ';' : ':');
  const base: ResolvedExecutable = {
    name,
    absolutePath: null,
    launcherKind: 'missing',
    source: 'none',
    isShim: 'unknown',
    otherCandidates: [],
  };

  if (name.length === 0 || /[\\/]/.test(name)) {
    return { ...base, rejectedReason: 'command name must be a bare name without directory separators' };
  }

  if (options.explicitPath !== undefined) {
    if (!p.isAbsolute(options.explicitPath)) {
      return { ...base, rejectedReason: 'explicit executable path must be absolute' };
    }
    if (!isRunnableFile(options.explicitPath, platform)) {
      return { ...base, source: 'explicit', rejectedReason: 'explicit executable path is not a runnable file' };
    }
    const c = classifyLauncher(options.explicitPath, platform);
    return { ...base, absolutePath: options.explicitPath, launcherKind: c.kind, isShim: c.isShim, source: 'explicit' };
  }

  const pathValue = options.pathValue ?? process.env.PATH ?? process.env.Path ?? '';
  const pathExt = options.pathExt ?? (platform === 'win32' ? process.env.PATHEXT ?? DEFAULT_PATHEXT : '');
  const found: string[] = [];
  for (const rawDir of pathValue.split(delimiter)) {
    const dir = rawDir.trim().replace(/^"(.*)"$/, '$1');
    // Relative PATH entries (including ".") are ignored: they would make
    // resolution depend on the current directory.
    if (dir.length === 0 || !p.isAbsolute(dir)) continue;
    for (const cand of candidateNames(name, platform, pathExt)) {
      const full = p.join(dir, cand);
      if (isRunnableFile(full, platform) && !found.includes(full)) found.push(full);
    }
  }
  if (found.length === 0) return base;

  // Prefer the first dispatchable launcher in PATH order; otherwise report the first match.
  const classified = found.map((f) => ({ f, ...classifyLauncher(f, platform) }));
  const chosen = classified.find((c) => isDispatchableKind(c.kind, platform)) ?? classified[0]!;
  return {
    ...base,
    absolutePath: chosen.f,
    launcherKind: chosen.kind,
    isShim: chosen.isShim,
    source: 'path-search',
    otherCandidates: found.filter((f) => f !== chosen.f),
  };
}

/** Wrap an absolute path the harness controls (for example the Node runtime). */
export function resolveExplicit(name: string, absolutePath: string, platform: NodeJS.Platform = process.platform): ResolvedExecutable {
  return resolveExecutable(name, { explicitPath: absolutePath, platform });
}
