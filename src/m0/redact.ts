/**
 * Redaction and secret scanning (proposal sections 7.2 and 8.2, tests T6, T9).
 *
 * Redaction is pattern-based and never needs to read a real credential: it
 * does not look up environment variable values. Callers may pass extra
 * literal values to remove (tests pass their synthetic sentinels).
 */
import os from 'node:os';

export interface RedactOptions {
  /** Extra literal strings to remove (for example synthetic test sentinels). */
  literals?: readonly string[];
  /** Home directory to replace with "~". Defaults to os.homedir(). */
  homeDir?: string;
  /** User name to replace with "<user>". Defaults to the OS user name when readable. */
  userName?: string;
  /** Host name to replace with "<host>". Defaults to os.hostname(). */
  hostName?: string;
  /** Temporary directory to replace with "<tmp>". Defaults to os.tmpdir(). */
  tmpDir?: string;
}

interface SecretPattern {
  id: string;
  re: RegExp;
}

/** Key-like patterns. Matching text is never printed by the scanner, only the pattern id. */
export const SECRET_PATTERNS: readonly SecretPattern[] = [
  { id: 'synthetic-sentinel', re: /SENTINEL-[A-Za-z0-9_-]+/g },
  { id: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]{8,}/g },
  { id: 'openai-key', re: /sk-(?:proj-)?[A-Za-z0-9_-]{16,}/g },
  { id: 'xai-key', re: /xai-[A-Za-z0-9_-]{16,}/g },
  { id: 'bearer-token', re: /Bearer\s+[A-Za-z0-9._~+/-]{16,}=*/g },
  { id: 'jwt', re: /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { id: 'long-base64', re: /[A-Za-z0-9+/]{40,}={0,2}/g },
  { id: 'long-hex', re: /\b[a-fA-F0-9]{40,}\b/g },
  {
    id: 'credential-assignment',
    re: /\b(?:OPENAI_API_KEY|CODEX_API_KEY|CODEX_ACCESS_TOKEN|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|XAI_API_KEY)\s*[=:]\s*\S+/g,
  },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Generic account names are not identifying and collide with ordinary words (for example a process "root"). */
const GENERIC_USER_NAMES = new Set(['root', 'user', 'admin', 'administrator', 'runner', 'node', 'nobody', 'guest']);

/** The OS user name when it is identifying, otherwise undefined. */
export function identifyingUserName(): string | undefined {
  try {
    const n = os.userInfo().username;
    return n.length >= 3 && !GENERIC_USER_NAMES.has(n.toLowerCase()) ? n : undefined;
  } catch {
    return undefined;
  }
}

/** Replace secrets, sentinels, home/temp paths, user and host names. */
export function redact(text: string, options: RedactOptions = {}): string {
  let out = text;
  for (const lit of options.literals ?? []) {
    if (lit.length > 0) out = out.split(lit).join('[REDACTED]');
  }
  for (const p of SECRET_PATTERNS) {
    out = out.replace(new RegExp(p.re.source, p.re.flags), `[REDACTED:${p.id}]`);
  }

  const tmp = options.tmpDir ?? os.tmpdir();
  const home = options.homeDir ?? os.homedir();
  const replacePath = (s: string, value: string, label: string): string => {
    if (value.length < 2) return s;
    let r = s.split(value).join(label);
    // Windows paths may appear with either separator or in different case.
    const alt = value.includes('\\') ? value.replace(/\\/g, '/') : value.replace(/\//g, '\\');
    r = r.split(alt).join(label);
    if (/^[A-Za-z]:/.test(value)) r = r.replace(new RegExp(escapeRegExp(value), 'gi'), label);
    return r;
  };
  // Temp first: on some systems the temp directory lives under the home directory.
  out = replacePath(out, tmp, '<tmp>');
  out = replacePath(out, home, '~');

  // Generic user-profile paths for any user name.
  out = out.replace(/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, '$1<user>');
  out = out.replace(/([A-Za-z]:\/Users\/)[^\\/\s"']+/gi, '$1<user>');
  out = out.replace(/\/home\/[^/\s"']+/g, '/home/<user>');
  out = out.replace(/\/Users\/[^/\s"']+/g, '/Users/<user>');

  const user = options.userName ?? identifyingUserName();
  if (user !== undefined && user.length >= 3) {
    out = out.replace(new RegExp(`\\b${escapeRegExp(user)}\\b`, 'g'), '<user>');
  }
  const host = options.hostName ?? os.hostname();
  if (host.length >= 3) out = out.replace(new RegExp(`\\b${escapeRegExp(host)}\\b`, 'gi'), '<host>');
  return out;
}

/** Return the ids of secret patterns found in text (never the matching text). */
export function scanForSecrets(text: string, literals: readonly string[] = []): string[] {
  const found = new Set<string>();
  for (const lit of literals) {
    if (lit.length > 0 && text.includes(lit)) found.add('literal');
  }
  for (const p of SECRET_PATTERNS) {
    if (new RegExp(p.re.source, p.re.flags.replace('g', '')).test(text)) found.add(p.id);
  }
  return [...found].sort();
}

/** Truncate to a maximum number of characters, marking the omission. */
export function excerpt(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n[... ${text.length - maxChars} characters omitted ...]`;
}
