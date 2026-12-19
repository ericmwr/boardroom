/**
 * Working-directory isolation (Assignment 004B.2, C8; since 005B.2B derived
 * from the runtime work root, ADR-007).
 *
 * Providers will run in a fresh folder attempts\a-<id> below the runtime
 * work root (step S5). Nothing is derived from the providers root any more:
 * the legacy %LOCALAPPDATA%\Boardroom\work directory is gone.
 *
 * Provider CLIs look for instruction and configuration files in the working
 * directory and in its parent folders (CLAUDE.md, AGENTS.md, .claude, ...).
 * scanDirectory checks, by presence only (lstat), whether any such name
 * exists in a folder. It never opens, reads or lists the contents of any
 * instruction or configuration entry it finds. The work-root validation
 * (work-root.ts) runs it on every existing ancestor of the work root.
 *
 * Limits, reported with every result: presence checks cannot prove that a
 * provider ignores cloud-synchronized skills, connectors, hooks, managed
 * settings or loaders this list does not know. Those need empirical
 * verification in a later, separately authorized step.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { AncestorFinding, IsolationStatus, ReadinessProvider, WorkingDirectoryReport, WorkRootReport } from './types.ts';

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

/**
 * The working-directory isolation report, derived from the work-root
 * validation (005B.2B). Without a configured work root there is no working
 * directory: isolation is UNAVAILABLE and the work root is a missing
 * prerequisite (ADR-007 section 3.3). Above a work root outside the profile
 * every listed name is contamination; an ancestor that cannot be inspected
 * is UNCERTAIN, never clean.
 */
export function inspectWorkingDirectory(o: { workRoot: WorkRootReport; findings: readonly AncestorFinding[]; ancestorsInspected: number; ancestorsComplete?: boolean }): WorkingDirectoryReport {
  const wr = o.workRoot;
  const namesChecked = ANCESTOR_NAMES.map((n) => n.name);
  const base = { source: 'work-root' as const, path: wr.path, status: wr.status, reason: wr.reason, entryCount: wr.entryCount, namesChecked, limitations: [...ISOLATION_LIMITATIONS] };
  if (wr.status === 'NOT_CONFIGURED') {
    return { ...base, ancestorsInspected: 0, findings: [], isolation: 'UNAVAILABLE', isolationReason: 'Runtime work root not configured (Option B); providers will not reach the top readiness level.' };
  }
  if (o.ancestorsInspected === 0 && o.findings.length === 0) {
    return { ...base, ancestorsInspected: 0, findings: [], isolation: 'UNAVAILABLE', isolationReason: `Parent folders not inspected (${wr.reason})` };
  }
  // By construction (V5) the work root lies outside the profile; personal-home is never a classification here.
  const findings = o.findings.map((f) => (f.classification === 'personal-home' ? { ...f, classification: 'contamination' as const } : f));
  const contamination = findings.filter((f) => f.classification === 'contamination');
  const uncertain = findings.filter((f) => f.classification === 'inaccessible');
  let isolation: IsolationStatus;
  let isolationReason: string;
  if (contamination.length > 0) {
    isolation = 'CONTAMINATED';
    isolationReason = `${contamination.length} instruction or configuration entr${contamination.length === 1 ? 'y was' : 'ies were'} found in parent folders of the work root (${[...new Set(contamination.map((c) => c.name))].join(', ')}).`;
  } else if (uncertain.length > 0) {
    isolation = 'UNCERTAIN';
    isolationReason = `No contamination found, but isolation is uncertain: ${[...new Set(uncertain.map((u) => `${u.name} not inspectable`))].join('; ')}.`;
  } else if (o.ancestorsComplete === false) {
    // 005B.2C: a parent folder that could not be verified was not scanned; nothing beneath it was looked at.
    isolation = 'UNCERTAIN';
    isolationReason = `No contamination found in the ${o.ancestorsInspected} parent folder(s) inspected, but not every parent folder of the work root could be verified and scanned (${wr.reason})`;
  } else {
    isolation = 'NO_CONTAMINATION_FOUND';
    isolationReason = 'No listed instruction or configuration entry was found in the parent folders of the work root. This is not proof of isolation (see limitations).';
  }
  return { ...base, ancestorsInspected: o.ancestorsInspected, findings, isolation, isolationReason };
}
