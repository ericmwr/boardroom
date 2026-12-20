/**
 * Sanitized classification of strict SDDL parser outcomes (Assignment
 * 005B.3F.3G, A-032-02). Test support only: diagnostic instrumentation for
 * the next hosted Windows observation of R30, never imported by `src/` or
 * `tools/`, and it changes no verdict. The production parser stays the only
 * judge: every acceptance question here is asked of `parseSddl` itself on a
 * reduced descriptor, so this module cannot accept anything the parser
 * refuses.
 *
 * Output never contains raw SDDL, a SID or its numbers, a user name or a
 * path: only the rejection category, the entry position, and SDDL tokens
 * that are exactly two upper-case letters (well-known aliases such as SY or
 * LA, flags such as OI, rights such as FA), which identify no account.
 */
import { parseSddl } from '../../src/readiness/sddl.ts';

const TWO = /^[A-Z]{2}$/;
const ACCEPTED_CHARS = /^[A-Za-z0-9:;()\-_]$/;

function charCategories(text: string): string {
  const found = new Set<string>();
  for (const ch of text) {
    if (ACCEPTED_CHARS.test(ch)) continue;
    if (ch === '{' || ch === '}') found.add('braces');
    else if (/\s/.test(ch)) found.add('spaces');
    else if (ch === '"' || ch === "'") found.add('quotes');
    else if (ch.charCodeAt(0) < 0x20) found.add('control characters');
    else if (ch.charCodeAt(0) > 0x7e) found.add('non-ASCII');
    else found.add('other punctuation');
  }
  return ['braces', 'spaces', 'quotes', 'other punctuation', 'non-ASCII', 'control characters'].filter((c) => found.has(c)).join(', ');
}

/** The SID token at `at` (numeric or two-character alias) and where it ends. */
function sidToken(text: string, at: number): { token: string; next: number } {
  if (text.startsWith('S-1-', at)) {
    const m = /^S-1-[0-9-]+/.exec(text.slice(at))!;
    const token = m[0].replace(/-+$/, '');
    return { token, next: at + token.length };
  }
  return { token: text.slice(at, at + 2), next: at + 2 };
}

/** Why the parser refuses a SID token (asked of the parser through an owner-only descriptor). */
function sidProblem(token: string): string | null {
  if (parseSddl(`O:${token}`).ok) return null;
  if (token.startsWith('S-1-')) return `numeric SID not accepted (${Math.max(0, token.split('-').length - 3)} sub-authorities)`;
  return TWO.test(token) ? `SID alias ${token} is not resolved by the strict parser` : 'SID not recognized';
}

function kindLabel(type: string): string {
  return type === 'A' ? 'allow' : type === 'D' ? 'deny' : /^[A-Z]{1,2}$/.test(type) ? `type ${type}` : 'type not recognized';
}

function aceProblem(body: string): string {
  const parts = body.split(';');
  if (parts.length !== 6) return `field count ${parts.length}`;
  const [type, flags, rights, objGuid, inhGuid, sid] = parts as [string, string, string, string, string, string];
  const label = kindLabel(type);
  if (!/^[A-Z]{1,2}$/.test(type)) return label;
  if (flags.length % 2 !== 0) return `(${label}): flags malformed`;
  for (let i = 0; i < flags.length; i += 2) {
    const f = flags.slice(i, i + 2);
    if (!parseSddl(`D:(A;${f};FA;;;SY)`).ok) return `(${label}): ${TWO.test(f) ? `flag ${f} is not accepted` : 'flag not recognized'}`;
  }
  if (!parseSddl(`D:(A;;${rights};;;SY)`).ok) {
    if (/^([A-Z]{2})+$/.test(rights)) {
      for (let i = 0; i < rights.length; i += 2) {
        const r = rights.slice(i, i + 2);
        if (!parseSddl(`D:(A;;${r};;;SY)`).ok) return `(${label}): rights token ${r} is not accepted`;
      }
    }
    return `(${label}): rights malformed`;
  }
  if (!parseSddl(`D:(A;;FA;${objGuid};;SY)`).ok) return `(${label}): object GUID malformed`;
  if (!parseSddl(`D:(A;;FA;;${inhGuid};SY)`).ok) return `(${label}): inherited object GUID malformed`;
  const s = sidProblem(sid);
  if (s !== null) return `(${label}): ${s}`;
  return `(${label}): not classified`;
}

/**
 * 'accepted' when the strict parser accepts the descriptor, otherwise one
 * sanitized sentence naming the part and the rejection category.
 */
export function classifySddlRejection(text: string): string {
  const parsed = parseSddl(text);
  if (parsed.ok) return 'accepted';
  if (typeof text !== 'string' || text.length === 0) return 'empty';
  if (/^[A-Za-z0-9:;()\-_]*$/.test(text) === false) return `characters outside the accepted set: ${charCategories(text)}`;
  if (parsed.reason === 'security descriptor too long') return 'too long';
  let at = 0;
  let section = 'start';
  for (const [prefix, name] of [['O:', 'owner'], ['G:', 'group']] as const) {
    if (!text.startsWith(prefix, at)) continue;
    const { token, next } = sidToken(text, at + 2);
    const p = sidProblem(token);
    if (p !== null) return `${name}: ${p}`;
    at = next;
    section = name;
  }
  if (text.startsWith('D:', at)) {
    at += 2;
    section = 'DACL';
    if (text.startsWith('NO_ACCESS_CONTROL', at)) at += 'NO_ACCESS_CONTROL'.length;
    else {
      for (const flag of ['P', 'AI', 'AR']) if (text.startsWith(flag, at)) at += flag.length;
      for (const flag of ['P', 'AI', 'AR']) if (text.startsWith(flag, at)) at += flag.length;
      const rest = text.slice(at);
      const sEnd = rest.indexOf('S:');
      const total = (sEnd < 0 ? rest : rest.slice(0, sEnd)).split('(').length - 1;
      let i = 0;
      while (text[at] === '(') {
        i += 1;
        const end = text.indexOf(')', at);
        if (end < 0) return `entry ${i}: unterminated`;
        const body = text.slice(at + 1, end);
        if (body.includes('(')) return `entry ${i}: nested parentheses`;
        if (!parseSddl(`D:(${body})`).ok) {
          const p = aceProblem(body);
          return p.startsWith('(') ? `entry ${i} of ${total} ${p}` : `entry ${i} of ${total}: ${p}`;
        }
        at = end + 1;
      }
    }
  }
  if (text.startsWith('S:', at)) return 'an audit (S:) part is present';
  if (at !== text.length) return `text after the parsed descriptor (${section})`;
  return 'not classified';
}

function who(token: string, userSid: string | null): string {
  if (userSid !== null && token === userSid) return 'current user';
  return TWO.test(token) ? token : 'other';
}

/**
 * A sanitized summary of an accepted descriptor, for comparing a hosted
 * runner with Eric's evidence: owner and group classes, DACL flags and each
 * entry's kind, principal (current user, a two-letter alias, or "other")
 * and inheritance. Never a SID, a rights mask or a path.
 */
export function describeAcceptedSddl(text: string, userSid: string | null): string {
  const parsed = parseSddl(text);
  if (!parsed.ok) return `rejected: ${classifySddlRejection(text)}`;
  const parts: string[] = [];
  let at = 0;
  for (const [prefix, name] of [['O:', 'owner'], ['G:', 'group']] as const) {
    if (!text.startsWith(prefix, at)) {
      parts.push(`${name} absent`);
      continue;
    }
    const { token, next } = sidToken(text, at + 2);
    parts.push(`${name} ${who(token, userSid)}`);
    at = next;
  }
  const dacl = parsed.sd.dacl;
  if (dacl === null) parts.push('no DACL part');
  else if (dacl.nullDacl) parts.push('null DACL');
  else {
    const flags = [dacl.protected ? 'protected' : null, dacl.autoInherited ? 'auto-inherited' : null, dacl.autoInheritReq ? 'auto-inherit-requested' : null].filter((x) => x !== null);
    parts.push(`DACL ${flags.length === 0 ? 'no flags' : flags.join(', ')}`);
    const bodies = [...text.slice(at).matchAll(/\(([^()]*)\)/g)].map((m) => m[1]!.split(';'));
    const entries = bodies.map((f) => `${kindLabel(f[0]!)} ${who(f[5]!, userSid)}${f[1]!.match(/.{2}/g)?.includes('ID') === true ? ' inherited' : ''}`);
    return `${parts.join('; ')}; ${dacl.aces.length} entries: ${entries.join(', ')}`;
  }
  return parts.join('; ');
}

/**
 * Whether a token user SID is a machine or domain account with relative ID
 * 500 (the built-in Administrator, which SDDL writes as the alias LA on its
 * own machine). Only the yes/no answer is ever reported.
 */
export function isRid500Account(userSid: string | null | undefined): boolean | null {
  if (typeof userSid !== 'string') return null;
  return /^S-1-5-21-\d{1,10}-\d{1,10}-\d{1,10}-500$/.test(userSid);
}

/**
 * The principal tokens a descriptor names (owner, group, every entry), as
 * two-letter aliases, "current user", or "numeric" for any other SID; sorted
 * and de-duplicated. Usable on a rejected descriptor as well.
 */
export function principalTokens(text: string, userSid: string | null): string {
  const out = new Set<string>();
  const add = (token: string): void => {
    out.add(userSid !== null && token === userSid ? 'current user' : TWO.test(token) ? token : token.startsWith('S-1-') ? 'numeric' : 'unrecognized');
  };
  const om = /^O:(S-1-[0-9-]+?|[A-Z]{2})(?=G:|D:|S:|$)/.exec(text);
  if (om !== null) add(om[1]!);
  const gm = /G:(S-1-[0-9-]+?|[A-Z]{2})(?=D:|S:|$)/.exec(text);
  if (gm !== null) add(gm[1]!);
  for (const m of text.matchAll(/\(([^()]*)\)/g)) {
    const f = m[1]!.split(';');
    if (f.length >= 6) add(f[f.length - 1]!);
  }
  return [...out].sort().join(', ');
}
