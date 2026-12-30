/**
 * Lines that look like secrets (Assignment 016C; specification 0.4, SNP-4,
 * SEC-1). Pure. Used twice: when a snapshot is made, and again whenever stored
 * text is shown or searched.
 *
 * A suspicious line is replaced as a whole by one fixed line, so line numbers
 * stay right. Only its number and the kind of finding are kept, never its text.
 * No screening finds every secret; the browser says so.
 *
 * Every expression runs on one line in time that grows with its length, and a
 * very long line is looked at in overlapping parts.
 */
export const WITHHELD_LINE = '[line withheld: possible secret]';

export const FINDINGS = {
  'private-key': 'Private key',
  token: 'Known form of an access token',
  'address-with-password': 'Address with a password',
  password: 'Password or secret value',
  'random-value': 'Long random value',
} as const;
export type Finding = keyof typeof FINDINGS;

export interface WithheldLine {
  line: number;
  kind: Finding;
}

const KEY_BEGIN = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|PuTTY-User-Key-File-\d/;
const KEY_END = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|Private-MAC:/;

const TOKENS = new RegExp(
  [
    'sk-(?:ant-|proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}', // OpenAI, Anthropic
    'xai-[A-Za-z0-9]{20,}',
    '(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}',
    'glpat-[A-Za-z0-9_-]{18,}',
    '(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}',
    'AIza[A-Za-z0-9_-]{30,}',
    'ya29\\.[A-Za-z0-9_-]{20,}',
    'GOCSPX-[A-Za-z0-9_-]{20,}',
    'xox[abeoprs]-[A-Za-z0-9-]{10,}',
    'hooks\\.slack\\.com/services/[A-Za-z0-9/]{20,}',
    '(?:sk|rk|pk|whsec)_(?:live|test)_[A-Za-z0-9]{16,}',
    'whsec_[A-Za-z0-9]{20,}',
    'npm_[A-Za-z0-9]{30,}',
    'pypi-[A-Za-z0-9_-]{30,}',
    'SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}',
    'hf_[A-Za-z0-9]{30,}',
    'dop_v1_[a-f0-9]{40,}',
    'shpat_[a-fA-F0-9]{30,}',
    'eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}', // signed tokens
    'AccountKey=[A-Za-z0-9+/=]{20,}',
    'SharedAccessSignature=|[?&]sig=[A-Za-z0-9%+/=]{20,}',
  ]
    .map((x) => `(?:${x})`)
    .join('|'),
);

const URL_PASSWORD = /[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@'"<>]{0,100}:([^\s@/'"<>]{1,200})@/i;
const SECRET_WORD = String.raw`(?:pass(?:word|wd|phrase|wort)?|pwd|kennwort|secret|token|api[_-]?key|apikey|access[_-]?key|account[_-]?key|auth[_-]?key|encryption[_-]?key|signing[_-]?key|private[_-]?key|client[_-]?secret|credentials?|connection[_-]?string)`;
/** name = "value", name: 'value', "name": "value", define('NAME', 'value') */
const QUOTED = new RegExp(String.raw`${SECRET_WORD}[A-Za-z0-9_-]{0,30}["'\]]{0,2}\s{0,10}(?:[:=]{1,3}>?|=>|,|\?\?|\|\|)\s{0,10}(["'${'`'}])([^"'${'`'}]{4,500})\1`, 'i');
/** NAME=value or name: value without quotes, as in settings files; also password=... inside a connection text */
const BARE = new RegExp(String.raw`(?:^|[\s;&?,_.-])["']?[A-Za-z0-9_.-]{0,40}${SECRET_WORD}[A-Za-z0-9_-]{0,20}["']?\s{0,10}[:=]\s{0,10}([^\s"'${'`'};,(){}<>[\]]{4,300})`, 'i');
const BEARER = /\b(?:bearer|basic)\s+([A-Za-z0-9._~+/=-]{16,})/i;
/** Values that name a place or stand for one, not a secret. */
const PLACEHOLDER = /^(?:\$|%|\{|<|#|@|process\.|env\.|os\.|import\.|config\.|settings\.|options\.|this\.|self\.|req\.|request\.)|^(?:x{3,}|\*{3,}|\.{3,}|-{3,})|^(?:your|my|some|the|an?|example|sample|dummy|changeme|change[-_]?me|placeholder|todo|none|null|undefined|true|false|string|text|number|boolean|required|optional|redacted|hidden|password|passwort|secret|token|unknown|void|any|bytes|str|object|promise|array)\b/i;
const RANDOM = /[A-Za-z0-9+/_-]{32,}={0,2}/g;

function entropy(s: string): number {
  const n = new Map<string, number>();
  for (const c of s) n.set(c, (n.get(c) ?? 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= (k / s.length) * Math.log2(k / s.length);
  return h;
}

/** A long value of mixed letters and digits without the shape of words or of a plain hash. */
function randomValue(line: string): boolean {
  for (const m of line.matchAll(RANDOM)) {
    const v = m[0].replace(/=+$/, '');
    if (/^[0-9a-fA-F-]+$/.test(v)) continue; // check sums and identifiers
    if (/^sha(?:256|384|512)-/.test(v)) continue;
    // A path, a class name list or a long identifier: mostly words.
    const words = v.split(/[/_-]|(?<=[a-z])(?=[A-Z])/).filter((x) => /^[A-Za-z]?[a-z]{2,}$/.test(x)).join('').length;
    if (words * 2 > v.length) continue;
    if (/[a-z]/.test(v) && /[A-Z]/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 3 && entropy(v) >= 4.2) return true;
  }
  return false;
}

function wordOnly(v: string): boolean {
  // An ordinary word or a dotted name of the program is not a value; anything with a digit or a sign is treated as one.
  return /^[A-Za-z][a-z]*(?:[A-Z][a-z]+)*(?:\.[A-Za-z_]+)*[?!]?$/.test(v);
}

function findingIn(s: string): Finding | null {
  if (TOKENS.test(s)) return 'token';
  const u = URL_PASSWORD.exec(s);
  if (u !== null && !PLACEHOLDER.test(u[1]!)) return 'address-with-password';
  const b = BEARER.exec(s);
  if (b !== null && !PLACEHOLDER.test(b[1]!) && /\d/.test(b[1]!)) return 'password';
  const q = QUOTED.exec(s);
  // Quoted text with spaces is a sentence for people, unless it is short enough for a pass phrase without an end mark.
  if (q !== null && !PLACEHOLDER.test(q[2]!) && !(/\s/.test(q[2]!) && (q[2]!.length > 60 || /[.!?:]\s*$|^[A-Z][a-z]+ /.test(q[2]!)))) return 'password';
  const w = BARE.exec(s);
  if (w !== null && !PLACEHOLDER.test(w[1]!) && !wordOnly(w[1]!)) return 'password';
  if (randomValue(s)) return 'random-value';
  return null;
}

const PART = 4000;
const OVERLAP = 600;

function findingOf(line: string): Finding | null {
  if (line.length <= PART) return findingIn(line);
  for (let i = 0; i < line.length; i += PART - OVERLAP) {
    const f = findingIn(line.slice(i, i + PART));
    if (f !== null) return f;
  }
  return null;
}

export interface Screened {
  text: string;
  lines: number;
  withheld: WithheldLine[];
}

/** The text with every suspicious line replaced. Unchanged text comes back as the same string. */
export function screenText(text: string): Screened {
  const lines = text.split('\n');
  const withheld: WithheldLine[] = [];
  let inKey = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let kind: Finding | null = null;
    if (inKey || KEY_BEGIN.test(line)) {
      kind = 'private-key';
      inKey = !KEY_END.test(line);
    } else if (line.length > 6) kind = findingOf(line);
    if (kind === null) continue;
    withheld.push({ line: i + 1, kind });
    lines[i] = line.endsWith('\r') ? `${WITHHELD_LINE}\r` : WITHHELD_LINE;
  }
  // A final line break ends the last line; it does not begin another one.
  const count = text === '' ? 0 : text.endsWith('\n') ? lines.length - 1 : lines.length;
  return { text: withheld.length === 0 ? text : lines.join('\n'), lines: count, withheld };
}
