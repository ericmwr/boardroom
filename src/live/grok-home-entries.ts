/**
 * Grok Build 2.0.25: entries of its dedicated home that a name alone cannot
 * accept (013B record, section 3; 013C record, section 4). Each one is accepted
 * only by exact name and only in its reviewed form. A link, a second name of a
 * file, another type or anything additional is refused.
 *
 * After the sign-in (A-055-01):
 *   memtrace             folder of the program's own memory-use numbers; never read as settings
 *   managed_config.lock  empty; held while organization settings are written. Those settings
 *                        have other names and stay blocked
 *   sign-in-page.json    which sign-in page was used last; holds no sign-in. The page decides which
 *                        account a later `grok login` opens, so only the one Eric used is accepted
 * After the first question (A-056-02):
 *   agent_id             an identifier of this computer for xAI's usage statistics; never reported by Boardroom
 *   worktrees.db         list of git working copies Grok made; Boardroom asks for none
 *   ai-tracking          database of code lines Grok wrote; it writes none here
 *   installed-plugins    accepted only while NO plugin is installed: an empty lock and an empty list
 *   managed-skills       the texts behind /goal and /loop, sent by Grok's own service after the sign-in and
 *                        refreshed at every start. Only those two, and only Markdown text
 *
 * Read-only. Database contents are never read beyond the format mark, and no
 * content is reported anywhere.
 */
import fs from 'node:fs';
import path from 'node:path';

/** 'home-configuration-added': an extension or instruction nobody reviewed. 'home-entry-unexpected': not the reviewed form. */
export type HomeEntryProblem = 'home-configuration-added' | 'home-entry-unexpected';
type Check = (entry: string) => HomeEntryProblem | null;

export const GROK_SIGN_IN_PAGE = '{"page":"cursor"}';

const SQLITE = Buffer.from('SQLite format 3\0', 'latin1');
const MAX_DATABASE_BYTES = 64 * 1024 * 1024;
const MAX_LIST_BYTES = 16 * 1024;
const MAX_SKILL_BYTES = 256 * 1024;
const MAX_SKILL_FILES = 40;
const MAX_SKILL_DEPTH = 3;
/** The only two skills Grok 2.0.25 takes from its service (GROK_MANAGED_SKILL_IDS in the program). */
const MANAGED_SKILLS: readonly string[] = ['goal', 'loop'];
const MARKDOWN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.md$/;
const SKILL_FOLDER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Names of a plain folder, or null: a link, a file or an unreadable folder is never accepted. */
export function plainNames(folder: string): string[] | null {
  try {
    return fs.lstatSync(folder).isDirectory() ? fs.readdirSync(folder) : null;
  } catch {
    return null;
  }
}

/** Size of a plain file under one name, or null. */
function plainSize(file: string): number | null {
  try {
    const st = fs.lstatSync(file);
    return st.isFile() && st.nlink === 1 ? st.size : null;
  } catch {
    return null;
  }
}

/** A plain file under one name with exactly this content; nothing larger is read. */
export function isExactly(file: string, content: string): boolean {
  if (plainSize(file) !== Buffer.byteLength(content)) return false;
  try {
    return content === '' || fs.readFileSync(file, 'utf8') === content;
  } catch {
    return false;
  }
}

/** Text of a plain file of at most `max` bytes, or null. */
function smallText(file: string, max: number): string | null {
  const size = plainSize(file);
  if (size === null || size > max) return null;
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** A bounded plain file that is empty or carries SQLite's format mark. Nothing behind the mark is read. */
function isDatabase(file: string): boolean {
  const size = plainSize(file);
  if (size === null || size > MAX_DATABASE_BYTES) return false;
  if (size === 0) return true;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(SQLITE.length);
      return fs.readSync(fd, head, 0, head.length, 0) === head.length && head.equals(SQLITE);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/** SQLite's own helper files beside a database. They can stay behind when the program is stopped. */
const COMPANIONS = ['-wal', '-shm', '-journal'] as const;
const isCompanion = (file: string): boolean => (plainSize(file) ?? Infinity) <= MAX_DATABASE_BYTES;

type Json = Record<string, unknown>;
const isRecord = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
function record(text: string | null): Json | null {
  if (text === null) return null;
  try {
    const v: unknown = JSON.parse(text);
    return isRecord(v) ? v : null;
  } catch {
    return null;
  }
}
const onlyKeys = (o: Json, allowed: readonly string[]): boolean => Object.keys(o).every((k) => allowed.includes(k));

const form = (ok: (entry: string) => boolean, problem: HomeEntryProblem = 'home-entry-unexpected'): Check => (entry) => (ok(entry) ? null : problem);

/** The registry file names no plugin and says nothing else. */
function noPluginListed(file: string): boolean {
  const r = record(smallText(file, MAX_LIST_BYTES));
  return r !== null && onlyKeys(r, ['version', 'repos']) && Number.isSafeInteger(r.version) && isRecord(r.repos) && Object.keys(r.repos).length === 0;
}

const noPlugins: Check = form((dir) => {
  const names = plainNames(dir);
  return names !== null && names.every((n) => (n === 'registry.lock' ? isExactly(path.join(dir, n), '') : n === 'registry.json' && noPluginListed(path.join(dir, n))));
}, 'home-configuration-added');

/** Only plain Markdown files in plainly named folders. Counts every file across the call. */
function markdownOnly(dir: string, count: { files: number }, depth = 1): boolean {
  const names = depth > MAX_SKILL_DEPTH ? null : plainNames(dir);
  return names !== null && names.every((n) => {
    const p = path.join(dir, n);
    if (MARKDOWN.test(n)) return ++count.files <= MAX_SKILL_FILES && (plainSize(p) ?? Infinity) <= MAX_SKILL_BYTES;
    return SKILL_FOLDER.test(n) && markdownOnly(p, count, depth + 1);
  });
}

/** Grok's note of when it last fetched which skill. */
function isSkillList(file: string): boolean {
  const r = record(smallText(file, MAX_LIST_BYTES));
  if (r === null || !onlyKeys(r, ['version', 'skills', 'lastInventoryAt']) || typeof r.version !== 'number' || !isRecord(r.skills)) return false;
  if (r.lastInventoryAt !== undefined && typeof r.lastInventoryAt !== 'number') return false;
  return onlyKeys(r.skills, MANAGED_SKILLS) && Object.values(r.skills).every((v) => isRecord(v) && onlyKeys(v, ['lastSyncedAt']));
}

const ownSkills: Check = form((dir) => {
  const names = plainNames(dir);
  const count = { files: 0 };
  return names !== null && names.every((n) => {
    const p = path.join(dir, n);
    return n === '.sync-manifest.json' ? isSkillList(p) : MANAGED_SKILLS.includes(n) && markdownOnly(p, count);
  });
}, 'home-configuration-added');

const TRACKING = 'ai-code-tracking.db';

export const GROK_CHECKED: ReadonlyMap<string, Check> = new Map<string, Check>([
  ['memtrace', form((p) => plainNames(p) !== null)],
  ['managed_config.lock', form((p) => isExactly(p, ''))],
  ['sign-in-page.json', form((p) => isExactly(p, GROK_SIGN_IN_PAGE))],
  ['agent_id', form((p) => UUID.test(smallText(p, 36) ?? ''))],
  ['worktrees.db', form(isDatabase)],
  ...COMPANIONS.map((c): [string, Check] => [`worktrees.db${c}`, form(isCompanion)]),
  ['ai-tracking', form((dir) => plainNames(dir)?.every((n) => (n === TRACKING ? isDatabase(path.join(dir, n)) : COMPANIONS.some((c) => n === `${TRACKING}${c}`) && isCompanion(path.join(dir, n)))) === true)],
  ['installed-plugins', noPlugins],
  ['managed-skills', ownSkills],
]);
