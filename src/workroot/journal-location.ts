/**
 * Location of the work-root ownership journal (Assignment 005B.3D, step
 * S3.3; proposal sections 6.1, 6.2; Architect decision I-4).
 *
 * Accepted production location (unchanged):
 *
 *   %LOCALAPPDATA%\Boardroom\state\work-root.jsonl
 *
 * The location is always derived from an injected anchor: production
 * derives it from the LOCALAPPDATA and USERPROFILE values the caller
 * passes in; tests pass the values of a disposable fixture layout. Nothing
 * here reads the real environment, touches the file system or creates
 * anything. There is no command-line option, environment variable or
 * configuration file that moves the journal.
 *
 * Trust anchor (contract J as amended by S4-1, 009B: AM-1 with AM-4/G10):
 * the profile chain. Components from the drive (or file-system) root down
 * to %LOCALAPPDATA% need integrity: "ancestor" means both reparse
 * detections, G9 and an owner in the accepted set, so another principal may
 * read their names but not delete or replace them. %LOCALAPPDATA% itself
 * (the "anchor") additionally needs G10: no other principal may create
 * entries in it. Boardroom's own folders below it are "private" (owner
 * current user, entries only for the current user, SYSTEM and
 * Administrators); the journal is the "file", also private. A LOCALAPPDATA
 * outside the profile has no trust anchor and is refused.
 */
import path from 'node:path';

export const JOURNAL_FOLDER_NAMES = ['Boardroom', 'state'] as const;
export const JOURNAL_FILE_NAME = 'work-root.jsonl';

type PathApi = typeof path.posix;

export type ChainRole = 'ancestor' | 'anchor' | 'private';

export interface JournalChainComponent {
  path: string;
  role: ChainRole;
  /** Label used in reports: never a path. */
  label: string;
}

export interface JournalLocation {
  api: PathApi;
  caseInsensitive: boolean;
  /** The profile folder (trust anchor). */
  profile: string;
  /** %LOCALAPPDATA%: must exist; never created by Boardroom. */
  anchor: string;
  /** Folders Boardroom may create below the anchor (non-recursively, writer only, S4 and fixtures). */
  folders: string[];
  stateDir: string;
  file: string;
  /** Every folder from the root to state\, root first, with its contract J role. */
  chain: JournalChainComponent[];
}

export type LocationRefusal = 'localappdata-unset' | 'userprofile-unset' | 'not-absolute' | 'outside-profile';
export type LocationResult = { ok: true; location: JournalLocation } | { ok: false; reason: LocationRefusal };

function fold(p: string, ci: boolean): string {
  return ci ? p.toLowerCase() : p;
}

function within(child: string, parent: string, api: PathApi, ci: boolean): boolean {
  const c = fold(api.normalize(child), ci);
  const p = fold(api.normalize(parent), ci).replace(/[\\/]+$/, '');
  return c.startsWith(p + api.sep) && c.length > p.length + 1;
}

/** Root-to-leaf components of an absolute path. */
function components(p: string, api: PathApi): string[] {
  const out: string[] = [];
  let cur = api.resolve(p);
  for (;;) {
    out.unshift(cur);
    const parent = api.dirname(cur);
    if (parent === cur) return out;
    cur = parent;
  }
}

/** The journal location below an anchor inside a profile (both injected). */
export function journalLocationAt(anchor: string, profile: string, platform: NodeJS.Platform): LocationResult {
  // The journal is a physical location of the host running the tool, like the provider homes: the
  // host's own path rules apply (Windows on Windows). Only comparisons fold case for a Windows run.
  const api: PathApi = path;
  const ci = platform === 'win32';
  if (!api.isAbsolute(anchor) || !api.isAbsolute(profile)) return { ok: false, reason: 'not-absolute' };
  if (!within(anchor, profile, api, ci)) return { ok: false, reason: 'outside-profile' };
  const boardroom = api.join(anchor, JOURNAL_FOLDER_NAMES[0]);
  const stateDir = api.join(boardroom, JOURNAL_FOLDER_NAMES[1]);
  const file = api.join(stateDir, JOURNAL_FILE_NAME);
  const profileDepth = components(profile, api).length;
  const anchorDepth = components(anchor, api).length;
  const chain = components(stateDir, api).map((c, i): JournalChainComponent => {
    const role: ChainRole = i + 1 < anchorDepth ? 'ancestor' : i + 1 === anchorDepth ? 'anchor' : 'private';
    const below = i + 1 - profileDepth;
    const label = below < 0 ? `<profile>${`${api.sep}..`.repeat(profileDepth - 1 - i)}` : below === 0 ? '<profile>' : `<profile>${api.sep}${components(stateDir, api).slice(profileDepth, i + 1).map((x) => api.basename(x)).join(api.sep)}`;
    return { path: c, role, label };
  });
  return { ok: true, location: { api, caseInsensitive: ci, profile, anchor, folders: [boardroom, stateDir], stateDir, file, chain } };
}

/**
 * Production location from the given environment values: LOCALAPPDATA and
 * USERPROFILE (Windows) or HOME (other hosts, cloud runs only). The caller
 * passes a getter; nothing here reads the process environment.
 */
export function productionJournalLocation(platform: NodeJS.Platform, get: (name: string) => string | undefined, homeDir: string): LocationResult {
  const anchor = get('LOCALAPPDATA');
  if (anchor === undefined || anchor.length === 0) return { ok: false, reason: 'localappdata-unset' };
  const profile = platform === 'win32' ? get('USERPROFILE') : homeDir;
  if (profile === undefined || profile.length === 0) return { ok: false, reason: 'userprofile-unset' };
  return journalLocationAt(anchor, profile, platform);
}
