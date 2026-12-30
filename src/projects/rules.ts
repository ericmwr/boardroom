/**
 * What a project snapshot may contain (Assignment 016C; specification 0.4,
 * section 6; ADR-015). Pure: no file-system access, no process, no database.
 *
 * Three layers decide by name, in this order:
 *   1. always left out: credentials, keys, version-control data, databases and
 *      Boardroom's own data. No setting reaches this layer.
 *   2. left out by default: packages, build output, lock files and names in
 *      .gitignore. Eric can include each group.
 *   3. Eric's own patterns. They only ever leave more out.
 * What a name does not show (first bytes, size, coding, links) is decided in
 * inspect.ts, and suspicious lines in screening.ts.
 *
 * Every change of these rules or of screening.ts needs a new RULES_VERSION: it
 * is part of a snapshot's identity.
 */
export const RULES_VERSION = 1;

/** Provisional limits (H in the specification; C-Q2). A project above them is refused, never cut. */
export interface Limits {
  files: number;
  textBytes: number;
  fileBytes: number;
  /** Everything a listing returns, left-out entries included. */
  entries: number;
  depth: number;
}
export const LIMITS: Readonly<Limits> = Object.freeze({ files: 20_000, textBytes: 300 * 1024 * 1024, fileBytes: 1024 * 1024, entries: 200_000, depth: 64 });

export type LeftOutClass = 'protected' | 'excluded' | 'unsupported' | 'unreadable';

/** Every reason to leave something out: its class and the sentence Eric sees. */
export const REASONS = {
  'version-control': ['protected', 'Version-control data. Its history is not read.'],
  credentials: ['protected', 'Known file or folder for passwords, tokens or settings with secrets.'],
  key: ['protected', 'Key or certificate file.'],
  database: ['protected', 'Database or database copy.'],
  'boardroom-data': ['protected', "Boardroom's own data."],
  packages: ['excluded', 'Installed packages of other people.'],
  build: ['excluded', 'Build output or cache.'],
  'lock-file': ['excluded', 'Generated list of package versions.'],
  ignored: ['excluded', "Named in the project's .gitignore."],
  owner: ['excluded', 'Left out by your own list.'],
  binary: ['unsupported', 'Not text: a picture, archive, program or similar.'],
  encoding: ['unsupported', 'Text in a coding that Boardroom does not read yet. Only UTF-8 is read.'],
  'too-large': ['unsupported', 'Larger than the limit for one file (1 MB).'],
  'special-name': ['unsupported', 'A name that Windows treats specially or that cannot be shown safely.'],
  link: ['unsupported', 'A link, junction or other special entry. Boardroom never follows one.'],
  'hard-link': ['unsupported', 'The file has a second name elsewhere.'],
  'online-only': ['unsupported', 'Exists only online. Reading it would download it.'],
  unreadable: ['unreadable', 'Windows did not allow reading it.'],
  changed: ['unreadable', 'It changed while Boardroom was reading it.'],
  unverified: ['unreadable', 'The two checks of this entry did not agree.'],
} as const satisfies Record<string, readonly [LeftOutClass, string]>;

export type Reason = keyof typeof REASONS;
export const isReason = (x: string): x is Reason => Object.hasOwn(REASONS, x);

/** The groups Eric may include. */
export const GROUPS = { packages: 'Installed packages', build: 'Build output and caches', 'lock-file': 'Lock files', ignored: 'Names in .gitignore' } as const;
export type Group = keyof typeof GROUPS;
export const isGroup = (x: unknown): x is Group => typeof x === 'string' && Object.hasOwn(GROUPS, x);

export interface ScopeSettings {
  /** Groups of layer 2 that Eric wants in the snapshot. */
  include: Group[];
  /** Eric's own patterns, each leaving something out. */
  patterns: string[];
}
export const NO_SETTINGS: ScopeSettings = { include: [], patterns: [] };
export const MAX_PATTERNS = 100;
export const MAX_PATTERN_LENGTH = 200;

const set = (s: string): ReadonlySet<string> => new Set(s.split(/\s+/));

const VCS = set('.git .hg .svn .bzr .jj cvs');
const CREDENTIAL_FOLDERS = set('.ssh .gnupg .gpg .aws .azure .kube .docker .gcloud .claude .codex .grok .password-store .terraform.d');
const CREDENTIAL_FILES = set(
  '.npmrc .yarnrc.yml .pypirc .netrc _netrc .git-credentials .htpasswd .dockercfg .pgpass pgpass.conf .my.cnf .s3cfg .boto .vault-token .terraformrc terraform.rc ' +
    'credentials credentials.json credentials.xml auth.json secrets.json secrets.yml secrets.yaml secrets.toml secret.json secret.yml secret.yaml kubeconfig wp-config.php ' +
    'local.settings.json service-account.json serviceaccount.json client_secret.json google-services.json nuget.config settings-security.xml master.key .envrc',
);
const CREDENTIAL_PATTERN = /^(?:client_secret|service[-_]?account|gcp[-_]?key)[^/]*\.json$|\.(?:tfstate|tfvars|publishsettings|rdp|ovpn|mobileprovision|kdbx?)(?:\..*)?$/;
const ENV_FILE = /^\.env(?:[._-].*)?$|\.env$/;
const HARMLESS_ENV = /example|sample|template/;
const KEY_EXTENSIONS = set('pem key p12 pfx pkcs12 p8 p7b p7c jks keystore ppk cer crt der asc gpg pgp pvk snk keytab');
const KEY_NAME = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:[._-].*)?$/;
const DATABASE_EXTENSIONS = set('sqlite sqlite2 sqlite3 sqlitedb db db3 s3db sl3 mdb accdb mdf ndf ldf sdf frm ibd myd myi dbf fdb gdb realm rdb ldb nsf dump pgdump bak bacpac dacpac duckdb');
const DATABASE_SUFFIX = /(?:-wal|-shm|-journal|\.sql\.[a-z0-9]+)$/;

const PACKAGE_FOLDERS = set('node_modules bower_components jspm_packages vendor .venv venv site-packages __pypackages__ pods .pnpm-store .yarn');
const BUILD_FOLDERS = set('dist build out obj target coverage .next .nuxt .output .svelte-kit .turbo .cache .parcel-cache __pycache__ .pytest_cache .mypy_cache .ruff_cache .tox .gradle .vs .terraform');
const BUILD_FILE = /\.min\.(?:js|css)$|\.(?:js|css|mjs|cjs)\.map$|\.tsbuildinfo$/;
const LOCK_FILES = set('package-lock.json npm-shrinkwrap.json yarn.lock pnpm-lock.yaml bun.lock composer.lock gemfile.lock poetry.lock pipfile.lock uv.lock cargo.lock go.sum packages.lock.json flake.lock mix.lock');
const BINARY_EXTENSIONS = set(
  'png jpg jpeg gif bmp ico webp avif tif tiff psd ai heic mp3 mp4 wav ogg flac m4a mov avi mkv webm zip gz tgz bz2 xz 7z rar tar zst cab iso dmg msi exe dll so dylib lib a o obj pdb class jar war ' +
    'wasm pyc pyo node bin dat woff woff2 ttf otf eot pdf doc docx xls xlsx ppt pptx odt ods odp bun.lockb lockb nupkg whl egg apk ipa blend fbx glb stl step dwg',
);

const extensionOf = (name: string): string => (name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.') + 1) : '');

/** Layer 1, by name. Null when the name says nothing. */
export function protectedName(name: string, kind: 'dir' | 'file'): Reason | null {
  const n = name.toLowerCase();
  if (VCS.has(n)) return 'version-control';
  if (kind === 'dir') return CREDENTIAL_FOLDERS.has(n) ? 'credentials' : null;
  const ext = extensionOf(n);
  if (KEY_EXTENSIONS.has(ext) || KEY_NAME.test(n)) return 'key';
  if (DATABASE_EXTENSIONS.has(ext) || DATABASE_SUFFIX.test(n)) return 'database';
  if (CREDENTIAL_FILES.has(n) || CREDENTIAL_PATTERN.test(n)) return 'credentials';
  if (ENV_FILE.test(n) && !HARMLESS_ENV.test(n)) return 'credentials';
  return null;
}

/** Layer 2, by name, without .gitignore. */
export function defaultGroup(name: string, kind: 'dir' | 'file'): Exclude<Group, 'ignored'> | null {
  const n = name.toLowerCase();
  if (kind === 'dir') return PACKAGE_FOLDERS.has(n) ? 'packages' : BUILD_FOLDERS.has(n) ? 'build' : null;
  return LOCK_FILES.has(n) ? 'lock-file' : BUILD_FILE.test(n) ? 'build' : null;
}

export const binaryName = (name: string): boolean => BINARY_EXTENSIONS.has(extensionOf(name.toLowerCase()));

const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\..*)?$/i;
/** Control characters and characters that change the reading direction or cannot be seen. */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

/** A name that cannot be stored and shown as exactly what it is. */
export function specialName(name: string): boolean {
  return name === '' || name === '.' || name === '..' || !name.isWellFormed() || /[\\/:*?"<>|]/.test(name) || /[. ]$/.test(name) || DEVICE_NAME.test(name) || UNSAFE_CHARS.test(name) || name.length > 255;
}

const latin = (b: Uint8Array, from: number, to: number): string => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('latin1', from, to);

/** A database whatever its name is, by its first bytes. */
export function databaseBytes(b: Uint8Array): boolean {
  const head = latin(b, 0, 4096);
  return (
    head.startsWith('SQLite format 3\0') || head.startsWith('PGDMP') || /^REDIS\d{4}/.test(head) || /^\0\x01\0\0Standard (?:Jet|ACE) DB/.test(head) || head.startsWith('\x01\x0f\0\0\x08') ||
    /^(?:\xef\xbb\xbf)?\s*(?:\/\*[^\n]*\*\/\s*|--\s*\n)*-- (?:MySQL dump|MariaDB dump|PostgreSQL database (?:cluster )?dump|phpMyAdmin SQL Dump)/.test(head)
  );
}

/** Text as Boardroom stores it, or the reason why it is not text. */
export function decodeText(b: Uint8Array): { text: string } | { reason: 'binary' | 'encoding' } {
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) return { reason: 'encoding' };
  if (b.includes(0)) return { reason: 'binary' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(b) };
  } catch {
    // Mostly printable bytes: an older Windows coding. Otherwise not text at all.
    let odd = 0;
    for (const x of b) if (x < 0x20 && x !== 0x09 && x !== 0x0a && x !== 0x0d && x !== 0x0c && x !== 0x1b) odd++;
    return { reason: odd * 50 > b.length ? 'binary' : 'encoding' };
  }
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

type Piece = { any: true } | { one: true } | { chars: string; not: boolean; ranges: [string, string][] } | { char: string };

function pieces(segment: string): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i]!;
    if (c === '*') {
      if (!('any' in (out.at(-1) ?? {}))) out.push({ any: true });
    } else if (c === '?') out.push({ one: true });
    else if (c === '\\' && i + 1 < segment.length) out.push({ char: segment[++i]! });
    else if (c === '[') {
      const end = segment.indexOf(']', i + 2);
      if (end < 0) {
        out.push({ char: c });
        continue;
      }
      let body = segment.slice(i + 1, end);
      const not = body.startsWith('!') || body.startsWith('^');
      if (not) body = body.slice(1);
      const ranges: [string, string][] = [];
      const chars = body.replace(/(.)-(.)/g, (_, a: string, b: string) => {
        ranges.push([a, b]);
        return '';
      });
      out.push({ chars, not, ranges });
      i = end;
    } else out.push({ char: c });
  }
  return out;
}

function pieceMatches(p: Piece, c: string): boolean {
  if ('one' in p) return true;
  if ('char' in p) return p.char === c;
  if ('chars' in p) return (p.chars.includes(c) || p.ranges.some(([a, b]) => a <= c && c <= b)) !== p.not;
  return false;
}

/** Greedy matching with one point of return: time grows with pattern times name, never faster. */
function segmentMatches(p: readonly Piece[], s: string): boolean {
  let i = 0;
  let j = 0;
  let star = -1;
  let mark = 0;
  while (j < s.length) {
    const cur = p[i];
    if (cur !== undefined && 'any' in cur) {
      star = i++;
      mark = j;
    } else if (cur !== undefined && pieceMatches(cur, s[j]!)) {
      i++;
      j++;
    } else if (star >= 0) {
      i = star + 1;
      j = ++mark;
    } else return false;
  }
  while (i < p.length && 'any' in p[i]!) i++;
  return i === p.length;
}

export interface Pattern {
  negated: boolean;
  folderOnly: boolean;
  /** Null stands for "**": any number of folders. */
  segments: (Piece[] | null)[];
}

/** One line in .gitignore form, or null for an empty line or comment. Names compare without case, as on Windows. */
export function parsePattern(line: string): Pattern | null {
  let s = line.replace(/\r$/, '').replace(/(?<!\\)[ \t]+$/, '');
  if (s === '' || s.startsWith('#')) return null;
  const negated = s.startsWith('!');
  if (negated) s = s.slice(1);
  const folderOnly = s.endsWith('/');
  s = s.replace(/\/+$/, '');
  const anchored = s.includes('/');
  const parts = s.replace(/^\/+/, '').toLowerCase().split('/').filter((x) => x !== '');
  if (parts.length === 0 || parts.length > 32) return null;
  const segments = parts.map((x) => (x === '**' ? null : pieces(x)));
  if (!anchored) segments.unshift(null);
  return { negated, folderOnly, segments };
}

/** Does the pattern name this path (its folders and name, relative to the pattern's own folder)? */
export function patternMatches(p: Pattern, path: readonly string[], kind: 'dir' | 'file'): boolean {
  if (p.folderOnly && kind !== 'dir') return false;
  // Table over pattern and path parts, one row at a time.
  let row = new Array<boolean>(path.length + 1).fill(false);
  row[0] = true;
  p.segments.forEach((seg, si) => {
    const next = new Array<boolean>(path.length + 1).fill(false);
    for (let j = 0; j <= path.length; j++) {
      // A "**" at the end stands for something inside the folder, not for the folder itself.
      if (seg === null) next[j] = si === p.segments.length - 1 && p.segments.length > 1 ? j > 0 && (row[j - 1]! || next[j - 1]!) : row[j]! || (j > 0 && next[j - 1]!);
      else next[j] = j > 0 && row[j - 1]! && segmentMatches(seg, path[j - 1]!.toLowerCase());
    }
    row = next;
  });
  return row[path.length]!;
}

export interface IgnoreFile {
  /** Number of folders between the source and this file. */
  depth: number;
  patterns: Pattern[];
}

export function parseIgnoreFile(text: string, depth: number): IgnoreFile {
  const patterns: Pattern[] = [];
  for (const line of text.split('\n').slice(0, 5000)) {
    if (line.length > 1000) continue;
    const p = parsePattern(line);
    if (p !== null) patterns.push(p);
  }
  return { depth, patterns };
}

/** The last matching line decides, the deepest file last, as in Git. */
export function ignored(files: readonly IgnoreFile[], path: readonly string[], kind: 'dir' | 'file'): boolean {
  let out = false;
  for (const f of files) for (const p of f.patterns) if (p.negated === out && patternMatches(p, path.slice(f.depth), kind)) out = !p.negated;
  return out;
}

/** Eric's settings as given by the browser, or the reason why they are not accepted. */
export function parseSettings(include: unknown, patterns: unknown): { settings: ScopeSettings } | { problem: string } {
  if (!Array.isArray(include) || !include.every(isGroup) || new Set(include).size !== include.length) return { problem: 'unknown group' };
  if (!Array.isArray(patterns) || patterns.length > MAX_PATTERNS) return { problem: `at most ${MAX_PATTERNS} own entries` };
  const list: string[] = [];
  for (const p of patterns as unknown[]) {
    if (typeof p !== 'string' || p.length > MAX_PATTERN_LENGTH || UNSAFE_CHARS.test(p)) return { problem: `an entry must be one line of at most ${MAX_PATTERN_LENGTH} characters` };
    const t = p.trim().replaceAll('\\', '/');
    if (t === '') continue;
    const parsed = parsePattern(t);
    if (parsed === null) return { problem: `this entry names nothing: ${t}` };
    if (parsed.negated) return { problem: 'an entry can only leave something out, so it cannot begin with "!"' };
    if (t.split('/').includes('..') || /^[A-Za-z]:/.test(t)) return { problem: 'an entry names something inside the project, for example docs/old/ or *.csv' };
    if (!list.includes(t)) list.push(t);
  }
  return { settings: { include: (Object.keys(GROUPS) as Group[]).filter((g) => include.includes(g)), patterns: list.sort() } };
}
