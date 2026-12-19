/**
 * Source identification for diagnostic and verification reports (002.3).
 *
 * Two independent facts are reported, and neither is ever invented:
 *
 * - gitRevision: read from the .git metadata files only when the folder is a
 *   Git checkout. Nothing is executed (git is not run). A GitHub ZIP download
 *   has no .git folder, so the revision is reported as unavailable, with the
 *   reason, instead of being guessed.
 * - sourceFingerprint: a SHA-256 over the harness, tool and test sources and
 *   the package files, computed the same way on every platform (line endings
 *   normalized to LF, paths sorted with '/' separators). It identifies the
 *   code that actually ran, including a ZIP download, and can be compared with
 *   the value published for a commit in the review packet.
 *
 * Both values are shortened (12 and 16 hex characters) so they stay below the
 * report redaction's long-hex pattern.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SourceInfo {
  gitRevision: string | null;
  gitRevisionNote: string;
  sourceFingerprint: string;
  fingerprintFiles: number;
}

/** Folders and files covered by the fingerprint, relative to the repository root. */
export const FINGERPRINT_DIRS: readonly string[] = ['src', 'tools', 'test', 'native'];
export const FINGERPRINT_FILES: readonly string[] = ['package.json', 'package-lock.json', 'tsconfig.json'];

const HEX40 = /^[0-9a-f]{40}$/;

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Reads HEAD from .git metadata without running git. Returns null with a reason when not reliably available. */
export function readGitRevision(repoRoot: string): { revision: string | null; note: string } {
  const dotGit = path.join(repoRoot, '.git');
  let gitDir: string;
  try {
    const st = fs.statSync(dotGit);
    if (st.isDirectory()) {
      gitDir = dotGit;
    } else {
      // Worktree or submodule: ".git" is a file holding "gitdir: <path>".
      const m = /^gitdir:\s*(.+)\s*$/m.exec(readText(dotGit) ?? '');
      if (m === null) return { revision: null, note: 'unavailable: .git is present but not readable as Git metadata' };
      gitDir = path.resolve(repoRoot, m[1]!.trim());
    }
  } catch {
    return { revision: null, note: 'unavailable: not a Git checkout (for example a ZIP download); see sourceFingerprint' };
  }
  const head = (readText(path.join(gitDir, 'HEAD')) ?? '').trim();
  if (HEX40.test(head)) return { revision: head.slice(0, 12), note: 'HEAD from .git metadata (detached); uncommitted changes are not detected, the fingerprint identifies the code that ran' };
  const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
  if (ref === undefined || !/^refs\/[A-Za-z0-9._\/-]+$/.test(ref)) return { revision: null, note: 'unavailable: HEAD could not be read' };
  const loose = (readText(path.join(gitDir, ...ref.split('/'))) ?? '').trim();
  if (HEX40.test(loose)) return { revision: loose.slice(0, 12), note: 'HEAD from .git metadata (branch ref); uncommitted changes are not detected, the fingerprint identifies the code that ran' };
  // Packed refs may live in the common directory of a worktree.
  const common = (readText(path.join(gitDir, 'commondir')) ?? '').trim();
  const packedDirs = [gitDir, ...(common.length > 0 ? [path.resolve(gitDir, common)] : [])];
  for (const d of packedDirs) {
    for (const line of (readText(path.join(d, 'packed-refs')) ?? '').split('\n')) {
      const [sha, name] = line.trim().split(' ');
      if (name === ref && sha !== undefined && HEX40.test(sha)) return { revision: sha.slice(0, 12), note: 'HEAD from .git metadata (packed ref); uncommitted changes are not detected, the fingerprint identifies the code that ran' };
    }
  }
  return { revision: null, note: 'unavailable: the branch ref could not be resolved' };
}

function listFiles(root: string, rel: string, out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const r = rel.length === 0 ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory()) listFiles(root, r, out);
    else if (e.isFile()) out.push(r);
  }
}

/** Platform-independent SHA-256 over the covered sources (LF-normalized). */
export function sourceFingerprint(repoRoot: string): { fingerprint: string; files: number } {
  const files: string[] = [];
  for (const d of FINGERPRINT_DIRS) listFiles(repoRoot, d, files);
  for (const f of FINGERPRINT_FILES) if (fs.existsSync(path.join(repoRoot, f))) files.push(f);
  files.sort();
  const h = createHash('sha256');
  for (const f of files) {
    const text = fs.readFileSync(path.join(repoRoot, ...f.split('/'))).toString('latin1').replace(/\r\n/g, '\n');
    h.update(`${f}\0${createHash('sha256').update(text, 'latin1').digest('hex')}\n`);
  }
  return { fingerprint: h.digest('hex').slice(0, 16), files: files.length };
}

export function sourceInfo(repoRoot: string): SourceInfo {
  const g = readGitRevision(repoRoot);
  const f = sourceFingerprint(repoRoot);
  return { gitRevision: g.revision, gitRevisionNote: g.note, sourceFingerprint: f.fingerprint, fingerprintFiles: f.files };
}
