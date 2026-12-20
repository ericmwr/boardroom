/**
 * Relative SID aliases in probe SDDL, resolved from the same descriptor's
 * numeric view (Assignment 005B.3F.3H, Architect finding A-033-01).
 *
 * Windows CI run 2 showed Get-Acl's SDDL text naming the runner's RID-500
 * account by the machine-relative alias LA, which the strict parser
 * (sddl.ts) rightly refuses: the alias does not say which machine it
 * belongs to. This module sits at the probe's representation boundary. It
 * never changes the strict parser, the contracts or G9 (sddl.ts is
 * byte-for-byte unchanged, pinned by s30 T-12); it only produces, from the
 * probe's own two views of one descriptor, the text that parser reads.
 */
import { MAX_SDDL_LENGTH, parseSddl, type Ace, type ParsedSecurityDescriptor } from './sddl.ts';

/** The strict parser's character set (sddl.ts); text outside it is never rewritten. */
const SDDL_CHARSET = /^[A-Za-z0-9:;()\-_]*$/;

/**
 * The numeric view of the same security descriptor that the probe's SDDL
 * text came from (005B.3F.3H). The probe builds it from the binary form of
 * the one Get-Acl object whose Sddl property it reports, so both describe
 * one read. SIDs are numeric strings exactly as the descriptor holds them;
 * nothing here is looked up, translated or taken from the current token.
 *
 * control: the descriptor's control flags. aces: the DACL entries in
 * descriptor order, or null when the DACL is null or absent (control tells
 * which). mask and sid are null for an entry type that carries no plain
 * access mask and SID (a custom entry); such an entry never resolves.
 */
export interface DescriptorView {
  control: number;
  owner: string | null;
  group: string | null;
  aces: null | { type: number; flags: number; mask: number | null; sid: string | null }[];
}

/** SE_DACL_PRESENT, SE_DACL_AUTO_INHERIT_REQ, SE_DACL_AUTO_INHERITED, SE_DACL_PROTECTED. */
export const CONTROL = { DACL_PRESENT: 0x0004, DACL_AUTO_INHERIT_REQ: 0x0100, DACL_AUTO_INHERITED: 0x0400, DACL_PROTECTED: 0x1000 } as const;

/**
 * Machine-relative and domain-relative SDDL aliases (Microsoft "SID
 * strings": the aliases whose RID is a DOMAIN_USER_RID_* or
 * DOMAIN_GROUP_RID_* value; RID numbers from winnt.h): each names the
 * relative identifier its SID must end in, below a domain or machine SID
 * S-1-5-21-a-b-c. Built-in aliases (DOMAIN_ALIAS_RID_*, S-1-5-32-x) are not
 * relative and never resolved here. The alias alone never says which
 * machine or domain; that part comes only from the descriptor's own numeric
 * SID at the same position, and the RID is a consistency check of that SID
 * against the alias's definition, never a source of identity.
 */
export const RELATIVE_SID_ALIASES: Readonly<Record<string, number>> = {
  LA: 500,
  LG: 501,
  DA: 512,
  DU: 513,
  DG: 514,
  DC: 515,
  DD: 516,
  CA: 517,
  SA: 518,
  EA: 519,
  PA: 520,
  RO: 498,
  CN: 522,
  AP: 525,
  KA: 526,
  EK: 527,
};

const UINT32_MAX = 4294967295;
/** Canonical decimal: 0, or no leading zero; at most 10 digits (the value is checked separately). */
const NUMERIC_SID = /^S-1-(0|[1-9]\d{0,9})((?:-(?:0|[1-9]\d{0,9})){1,15})$/;

/**
 * A structurally valid numeric SID (005B.3F.3H.1, A-033-03): revision 1;
 * the identifier authority in decimal form (Windows writes an authority of
 * 2^32 or more in hexadecimal, which is refused here); 1 to 15
 * sub-authorities (SID_MAX_SUB_AUTHORITIES); every value in canonical
 * decimal (no sign, no leading zero) within the unsigned 32-bit range.
 * Applied to every numeric SID of the view (owner, group, entries) at this
 * boundary; the strict parser's own SID reading is unchanged.
 */
export function isValidNumericSid(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = NUMERIC_SID.exec(s);
  if (m === null) return false;
  const values = [m[1]!, ...m[2]!.slice(1).split('-')];
  return values.every((v) => Number(v) <= UINT32_MAX);
}

/** S-1-5-21-a-b-c-RID: a valid numeric SID with exactly three domain sub-authorities and a RID. */
const DOMAIN_RELATIVE_SID = /^S-1-5-21-(\d+)-(\d+)-(\d+)-(\d+)$/;

/** Binary ACE type numbers for the SDDL type tokens the cross-check accepts. */
const ACE_TYPE_NUMBERS: Readonly<Record<string, number>> = {
  A: 0,
  D: 1,
  AU: 2,
  AL: 3,
  OA: 5,
  OD: 6,
  OU: 7,
  OL: 8,
};

/** OBJECT_INHERIT, CONTAINER_INHERIT, NO_PROPAGATE_INHERIT, INHERIT_ONLY, INHERITED (winnt.h; valid on every type here). */
const ACE_FLAG_BITS = { OI: 0x01, CI: 0x02, NP: 0x04, IO: 0x08, ID: 0x10 } as const;

/** Binary types of system-audit and system-alarm entries (AU, AL, OU, OL). */
const AUDIT_TYPES: ReadonlySet<number> = new Set([2, 3, 7, 8]);

/**
 * The remaining SDDL ACE flag tokens whose bit can be established exactly
 * (005B.3F.3H.1, A-033-02), by entry type. SUCCESSFUL_ACCESS_ACE_FLAG
 * (SA, 0x40) and FAILED_ACCESS_ACE_FLAG (FA, 0x80) are defined for
 * system-audit entries (ACE_HEADER), so they are accepted only on audit and
 * alarm types. TP (TRUST_PROTECTED_FILTER_ACE_FLAG) shares bit 0x40 with SA
 * and belongs to access-filter entries, which are not accepted; CR
 * (CRITICAL_ACE_FLAG, 0x20) has no type applicability established here.
 * Any other token, or any of these on another type, is never matched.
 */
const AUDIT_FLAG_BITS: Readonly<Record<string, number>> = { SA: 0x40, FA: 0x80 };

export type SidResolution =
  /** The SDDL (relative aliases replaced by the descriptor's numeric SIDs) agrees with the numeric view in every part. */
  | { status: 'consistent'; sddl: string; resolved: number }
  /** The strict parser refuses the text even after resolution: the original text is kept, so its refusal (G1) stands unchanged. */
  | { status: 'unparseable'; sddl: string; resolved: 0 }
  /** The text parses but disagrees with the numeric view: the result must not be used (fail closed). */
  | { status: 'inconsistent'; reason: string };

/**
 * Replaces each SID field holding a relative alias with the numeric SID the
 * descriptor holds at the same position, following the strict parser's
 * grammar. Returns null when the text does not follow that grammar (the
 * caller then keeps the original text, which the parser refuses).
 */
function substituteRelativeAliases(text: string, view: DescriptorView): { text: string; resolved: number } | { problem: string } | null {
  if (text.length === 0 || text.length > MAX_SDDL_LENGTH || !SDDL_CHARSET.test(text)) return null;
  let at = 0;
  let out = '';
  let resolved = 0;
  /** The SID token at `at`, as the parser reads it, and where it ends. */
  const token = (from: number): { tok: string; next: number } | null => {
    if (text.startsWith('S-1-', from)) {
      const m = /^S-1-[0-9-]+/.exec(text.slice(from));
      if (m === null) return null;
      const tok = m[0].replace(/-+$/, '');
      return { tok, next: from + tok.length };
    }
    if (from + 2 > text.length) return null;
    return { tok: text.slice(from, from + 2), next: from + 2 };
  };
  /** The replacement for one SID token, or a problem when an alias cannot be resolved from the view. */
  const replace = (tok: string, numeric: string | null | undefined): string | { problem: string } => {
    const rid = RELATIVE_SID_ALIASES[tok];
    if (rid === undefined) return tok;
    if (typeof numeric !== 'string') return { problem: `alias ${tok} has no numeric SID in the descriptor` };
    const m = isValidNumericSid(numeric) ? DOMAIN_RELATIVE_SID.exec(numeric) : null;
    if (m === null || Number(m[4]) !== rid) return { problem: `alias ${tok} does not match the descriptor's SID at its position` };
    resolved += 1;
    return numeric;
  };
  for (const [prefix, which] of [['O:', 'owner'], ['G:', 'group']] as const) {
    if (!text.startsWith(prefix, at)) continue;
    const t = token(at + 2);
    if (t === null) return null;
    const r = replace(t.tok, view[which]);
    if (typeof r !== 'string') return r;
    out += prefix + r;
    at = t.next;
  }
  if (text.startsWith('D:', at)) {
    const daclStart = at;
    at += 2;
    if (text.startsWith('NO_ACCESS_CONTROL', at)) at += 'NO_ACCESS_CONTROL'.length;
    else {
      while (text.startsWith('P', at) || text.startsWith('AI', at) || text.startsWith('AR', at)) at += text.startsWith('P', at) ? 1 : 2;
    }
    out += text.slice(daclStart, at);
    let i = 0;
    while (text[at] === '(') {
      const end = text.indexOf(')', at);
      if (end < 0) return null;
      const parts = text.slice(at + 1, end).split(';');
      if (parts.length !== 6) return null;
      const r = replace(parts[5]!, view.aces?.[i]?.sid);
      if (typeof r !== 'string') return r;
      parts[5] = r;
      out += `(${parts.join(';')})`;
      at = end + 1;
      i += 1;
    }
  }
  out += text.slice(at);
  return { text: out, resolved };
}

function flagBits(a: Ace): number {
  return (a.flags.OI ? ACE_FLAG_BITS.OI : 0) | (a.flags.CI ? ACE_FLAG_BITS.CI : 0) | (a.flags.NP ? ACE_FLAG_BITS.NP : 0) | (a.flags.IO ? ACE_FLAG_BITS.IO : 0) | (a.flags.ID ? ACE_FLAG_BITS.ID : 0);
}

/**
 * The exact flag byte the text's tokens stand for on an entry of this binary
 * type, or null when it cannot be established safely: a token not defined
 * for the type (TP, CR, SA or FA outside audit entries) or a token written
 * twice.
 */
function exactFlagByte(a: Ace, type: number): number | null {
  let bits = flagBits(a);
  const seen = new Set<string>();
  for (const t of a.flags.other) {
    const bit = AUDIT_TYPES.has(type) ? AUDIT_FLAG_BITS[t] : undefined;
    if (bit === undefined || seen.has(t)) return null;
    seen.add(t);
    bits |= bit;
  }
  return bits;
}

/** Every part of the parsed descriptor against the numeric view; the first disagreement, or null. */
function disagreement(sd: ParsedSecurityDescriptor, view: DescriptorView): string | null {
  // A-033-03: every numeric SID of the view is structurally valid, wherever it stands.
  for (const sid of [view.owner, view.group, ...(view.aces ?? []).map((a) => a.sid)]) if (sid !== null && !isValidNumericSid(sid)) return 'a numeric SID of the descriptor is not valid';
  if (sd.owner !== view.owner) return 'owner differs';
  if (sd.group !== view.group) return 'group differs';
  const present = (view.control & CONTROL.DACL_PRESENT) !== 0;
  if (sd.dacl === null) return present || view.aces !== null ? 'DACL presence differs' : null;
  if (!present) return 'DACL presence differs';
  if (sd.dacl.nullDacl !== (view.aces === null)) return 'null and empty DACL forms differ';
  if (sd.dacl.protected !== ((view.control & CONTROL.DACL_PROTECTED) !== 0)) return 'DACL protection differs';
  if (sd.dacl.autoInherited !== ((view.control & CONTROL.DACL_AUTO_INHERITED) !== 0)) return 'DACL auto-inherited flag differs';
  if (sd.dacl.autoInheritReq !== ((view.control & CONTROL.DACL_AUTO_INHERIT_REQ) !== 0)) return 'DACL auto-inherit-required flag differs';
  const aces = view.aces ?? [];
  if (sd.dacl.aces.length !== aces.length) return 'entry count differs';
  for (let i = 0; i < aces.length; i++) {
    const a = sd.dacl.aces[i]!;
    const v = aces[i]!;
    const n = `entry ${i + 1} of ${aces.length}`;
    const type = ACE_TYPE_NUMBERS[a.type];
    if (type === undefined || type !== v.type) return `${n}: type differs or is not supported`;
    if (v.mask === null || v.sid === null) return `${n}: the descriptor entry carries no plain mask and SID`;
    if (a.mask !== v.mask >>> 0) return `${n}: access mask differs`;
    if (a.sid !== v.sid) return `${n}: SID differs`;
    if (flagBits(a) !== (v.flags & 0x1f)) return `${n}: inheritance flags differ`;
    // A-033-02: every flag exactly, by type; never matched by presence alone.
    const exact = exactFlagByte(a, v.type);
    if (exact === null) return `${n}: an entry flag is not established for this entry type`;
    if (exact !== v.flags) return `${n}: entry flags differ`;
  }
  return null;
}

/**
 * Resolves relative SID aliases (for example LA) in probe SDDL from the
 * numeric view of the same descriptor, then checks the whole parsed
 * descriptor against that view (005B.3F.3H, A-033-01).
 *
 * - Only an alias of RELATIVE_SID_ALIASES is replaced, only by the numeric
 *   SID at its own position, and only when that SID is S-1-5-21-a-b-c-RID
 *   with the alias's RID. No account, token, elevation or machine name is
 *   consulted.
 * - The strict parser then reads the resolved text unchanged: any other
 *   unknown alias, a conditional entry or a malformed text is still refused
 *   ('unparseable', the original text is kept for that refusal).
 * - A text the parser accepts must agree with the view in owner, group,
 *   DACL presence and null/empty form, protection and auto-inheritance,
 *   entry count and order, and every entry's type, mask, SID and flags;
 *   any difference is 'inconsistent' and nothing of the result is used.
 *   An entry the view cannot express (no plain mask and SID) is never
 *   dropped: it makes the result inconsistent.
 */
export function resolveDescriptorSids(sddl: string, view: DescriptorView): SidResolution {
  const sub = substituteRelativeAliases(sddl, view);
  if (sub === null) return { status: 'unparseable', sddl, resolved: 0 };
  if ('problem' in sub) return { status: 'inconsistent', reason: sub.problem };
  const p = parseSddl(sub.text);
  if (!p.ok) return { status: 'unparseable', sddl, resolved: 0 };
  const d = disagreement(p.sd, view);
  if (d !== null) return { status: 'inconsistent', reason: d };
  return { status: 'consistent', sddl: sub.text, resolved: sub.resolved };
}
