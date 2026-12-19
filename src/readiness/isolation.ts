/**
 * Working-directory isolation (Assignment 004B.2, C8).
 *
 * Boardroom designates one empty working directory for future provider
 * launches, next to the providers root:
 *   default  %LOCALAPPDATA%\Boardroom\work
 *   general  <parent of the providers root>\work
 *
 * Provider CLIs look for instruction and configuration files in the working
 * directory and in its parent folders (CLAUDE.md, AGENTS.md, .claude, ...).
 * This module checks, by presence only (lstat), whether any such name exists
 * in the working directory's ancestors. It never opens, reads or lists the
 * contents of any instruction or configuration entry it finds.
 *
 * Limits, reported with every result: presence checks cannot prove that a
 * provider ignores cloud-synchronized skills, connectors, hooks, managed
 * settings or loaders this list does not know. Those need empirical
 * verification in a later, separately authorized step.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isWithin } from './homes.ts';
import type { AncestorFinding, IsolationStatus, ProvidersRootInfo, ReadinessProvider, WorkingDirectoryReport } from './types.ts';

export const WORK_DIR_NAME = 'work';

interface CheckedName {
  name: string;
  providers: ReadinessProvider[];
  /** Where the name comes from. */
  basis: 'assignment-004B.2' | 'provider-documentation';
  /** A provider's personal home folder: expected in the user profile itself. */
  personalHome?: boolean;
}

/**
 * Names checked in every ancestor. The first twelve are listed by Assignment
 * 004B.2; the rest are further documented instruction locations.
 */
export const ANCESTOR_NAMES: readonly CheckedName[] = [
  { name: 'CLAUDE.md', providers: ['claude', 'grok'], basis: 'assignment-004B.2' },
  { name: 'AGENTS.md', providers: ['codex', 'grok'], basis: 'assignment-004B.2' },
  { name: 'GROK.md', providers: ['grok'], basis: 'assignment-004B.2' },
  { name: '.claude', providers: ['claude', 'grok'], basis: 'assignment-004B.2', personalHome: true },
  { name: '.codex', providers: ['codex'], basis: 'assignment-004B.2', personalHome: true },
  { name: '.grok', providers: ['grok'], basis: 'assignment-004B.2', personalHome: true },
  { name: '.cursor', providers: ['grok'], basis: 'assignment-004B.2', personalHome: true },
  { name: '.agents', providers: ['codex'], basis: 'assignment-004B.2', personalHome: true },
  { name: '.mcp.json', providers: ['claude', 'grok'], basis: 'assignment-004B.2' },
  { name: '.git', providers: ['codex', 'claude', 'grok'], basis: 'assignment-004B.2' },
  { name: 'CLAUDE.local.md', providers: ['claude'], basis: 'provider-documentation' },
  { name: 'AGENTS.override.md', providers: ['codex'], basis: 'provider-documentation' },
  { name: '.cursorrules', providers: ['grok'], basis: 'provider-documentation' },
  { name: '.envrc', providers: ['grok'], basis: 'provider-documentation' },
];

export const ISOLATION_LIMITATIONS: readonly string[] = [
  'Presence checks only: no instruction or configuration file was opened or read.',
  'Offline inspection cannot prove that cloud-synchronized skills, claude.ai connectors, hooks, plugins, managed settings or provider-specific loaders are disabled. That needs empirical verification in a later, separately authorized step.',
  'Only the names listed in this report are checked; a provider version may load other locations.',
  'Case: on Windows the file system matches names regardless of case; elsewhere only the listed spelling is checked.',
];

export interface WorkDirOptions {
  platform: NodeJS.Platform;
  /** The user profile (USERPROFILE on Windows, the home directory elsewhere). */
  profileDir: string;
  repoRoot: string;
  root: ProvidersRootInfo;
  /** Test hook: replaces fs.lstatSync for the parent-folder presence checks. */
  lstat?: (p: string) => fs.Stats;
}

/** The designated working directory for a providers root, or null when the root is not usable. */
export function workDirFor(root: ProvidersRootInfo): string | null {
  if (root.status !== 'OK' || root.path === null) return null;
  return path.join(path.dirname(root.path), WORK_DIR_NAME);
}

function entryType(st: fs.Stats): AncestorFinding['entryType'] {
  if (st.isSymbolicLink()) return 'link';
  if (st.isDirectory()) return 'directory';
  if (st.isFile()) return 'file';
  return 'other';
}

/** Presence-only scan of one directory for the checked names. */
export function scanDirectory(dir: string, o: { platform: NodeJS.Platform; profileDir: string; lstat?: (p: string) => fs.Stats }): AncestorFinding[] {
  const lstat = o.lstat ?? ((p: string) => fs.lstatSync(p));
  const out: AncestorFinding[] = [];
  const isProfile = o.platform === 'win32' ? path.resolve(dir).toLowerCase() === path.resolve(o.profileDir).toLowerCase() : path.resolve(dir) === path.resolve(o.profileDir);
  for (const n of ANCESTOR_NAMES) {
    let st: fs.Stats;
    try {
      st = lstat(path.join(dir, n.name));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') continue;
      out.push({ directory: dir, name: n.name, entryType: 'unknown', classification: 'inaccessible', providers: [...n.providers], note: `Presence could not be established (${code ?? 'error'}).` });
      continue;
    }
    const type = entryType(st);
    if (isProfile && n.personalHome === true) {
      out.push({
        directory: dir,
        name: n.name,
        entryType: type,
        classification: 'personal-home',
        providers: [...n.providers],
        note: 'Personal provider folder in the user profile, which is a parent of the working directory. Boardroom uses dedicated homes instead, but whether a provider still reads this folder from a parent directory is unverified.',
      });
      continue;
    }
    out.push({
      directory: dir,
      name: n.name,
      entryType: type,
      classification: 'contamination',
      providers: [...n.providers],
      note: n.name === '.git' ? 'A Git repository encloses this location; providers may treat it as a project root.' : 'A provider may load instructions or configuration from this parent folder.',
    });
  }
  return out;
}

/** Inspect the designated working directory and all of its existing ancestors. Read-only. */
export function inspectWorkingDirectory(o: WorkDirOptions): WorkingDirectoryReport {
  const namesChecked = ANCESTOR_NAMES.map((n) => n.name);
  const limitations = [...ISOLATION_LIMITATIONS];
  const base = { namesChecked, limitations, ancestorsInspected: 0, findings: [] as AncestorFinding[], entryCount: null as number | null };
  const work = workDirFor(o.root);
  if (work === null) {
    return { ...base, path: null, status: 'UNAVAILABLE', reason: `Providers root: ${o.root.reason}`, isolation: 'UNAVAILABLE', isolationReason: 'The working directory cannot be determined.' };
  }
  const invalid = (reason: string): WorkingDirectoryReport => ({ ...base, path: work, status: 'INVALID', reason, isolation: 'CONTAMINATED', isolationReason: reason });
  if (isWithin(work, o.repoRoot, o.platform) || isWithin(o.repoRoot, work, o.platform)) return invalid('The working directory must lie outside the Boardroom repository.');
  for (const personal of ['.claude', '.codex', '.grok', '.cursor', '.agents']) {
    if (isWithin(work, path.join(o.profileDir, personal), o.platform)) return invalid(`The working directory must not lie inside a personal provider folder (~/${personal}).`);
  }

  let status: WorkingDirectoryReport['status'] = 'ABSENT';
  let reason = 'Does not exist yet (initialization would create it, empty).';
  let entryCount: number | null = null;
  try {
    const st = fs.lstatSync(work);
    if (st.isSymbolicLink()) return invalid('The working directory is a symbolic link or junction; Boardroom does not follow links.');
    if (!st.isDirectory()) return invalid('A file exists where the working directory should be.');
    try {
      entryCount = fs.readdirSync(work).length;
    } catch (e) {
      return { ...invalid(`The working directory could not be listed (${(e as NodeJS.ErrnoException).code ?? 'error'}).`), isolation: 'UNCERTAIN' };
    }
    status = entryCount === 0 ? 'EMPTY' : 'NOT_EMPTY';
    reason = entryCount === 0 ? 'Exists and is empty.' : `Exists and holds ${entryCount} entr${entryCount === 1 ? 'y' : 'ies'} (names not read). Boardroom never empties it; move the content yourself or choose another root.`;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') return { ...invalid(`The working directory could not be inspected (${code ?? 'error'}).`), isolation: 'UNCERTAIN' };
  }

  // Every ancestor up to the file-system root, presence only.
  const findings: AncestorFinding[] = [];
  let ancestors = 0;
  let dir = path.dirname(work);
  for (;;) {
    let exists = true;
    try {
      exists = fs.lstatSync(dir).isDirectory();
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') exists = false;
      else {
        findings.push({ directory: dir, name: '(directory)', entryType: 'unknown', classification: 'inaccessible', providers: ['codex', 'claude', 'grok'], note: `The parent folder could not be inspected (${code ?? 'error'}).` });
        exists = false;
      }
    }
    if (exists) {
      ancestors += 1;
      findings.push(...scanDirectory(dir, { platform: o.platform, profileDir: o.profileDir, ...(o.lstat !== undefined ? { lstat: o.lstat } : {}) }));
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const contamination = findings.filter((f) => f.classification === 'contamination');
  const uncertain = findings.filter((f) => f.classification !== 'contamination');
  let isolation: IsolationStatus;
  let isolationReason: string;
  if (status === 'NOT_EMPTY' || contamination.length > 0) {
    isolation = 'CONTAMINATED';
    isolationReason = [
      status === 'NOT_EMPTY' ? 'The working directory is not empty.' : null,
      contamination.length > 0 ? `${contamination.length} instruction or configuration entr${contamination.length === 1 ? 'y was' : 'ies were'} found in parent folders (${[...new Set(contamination.map((c) => c.name))].join(', ')}).` : null,
    ]
      .filter((x) => x !== null)
      .join(' ');
  } else if (uncertain.length > 0) {
    isolation = 'UNCERTAIN';
    isolationReason = `No contamination found, but isolation is uncertain: ${[...new Set(uncertain.map((u) => (u.classification === 'personal-home' ? `personal ${u.name} folder in the user profile` : `${u.name} not inspectable`)))].join('; ')}.`;
  } else {
    isolation = 'NO_CONTAMINATION_FOUND';
    isolationReason = 'No listed instruction or configuration entry was found in the working directory or its parent folders. This is not proof of isolation (see limitations).';
  }
  return { ...base, path: work, status, reason, entryCount, ancestorsInspected: ancestors, findings, isolation, isolationReason };
}
