/**
 * Strict security-descriptor (SDDL) parsing and the read-only permission
 * contracts of ADR-007 section 5 (Assignment 005B.2B, step S2).
 *
 * Input is the SDDL text that the read-only Windows PowerShell probe reads
 * with Get-Acl (never through a reparse point). Nothing here changes a
 * permission, and nothing here is a complete effective-access calculation:
 * it is a strict reading of the owner and the access-control entries. It
 * does not evaluate privileges (backup, restore, take ownership), group
 * membership, integrity labels, central access policies (the SACL is not
 * read) or grants outside the DACL (ADR-007 section 5.5).
 *
 * Raw SIDs never leave this module: results carry principal classes only
 * ("current user", "SYSTEM", "Administrators", "other (n)").
 */

// ---------------------------------------------------------------------------
// SIDs and principal classes
// ---------------------------------------------------------------------------

export const SID_SYSTEM = 'S-1-5-18';
export const SID_ADMINISTRATORS = 'S-1-5-32-544';

/**
 * Well-known SDDL SID aliases (Microsoft "SID strings"). Domain-relative
 * aliases (for example LA, DA) depend on the machine and are not resolved:
 * an unknown alias makes the descriptor unparseable (UNCERTAIN).
 */
const SID_ALIASES: Readonly<Record<string, string>> = {
  SY: SID_SYSTEM,
  BA: SID_ADMINISTRATORS,
  BU: 'S-1-5-32-545',
  BG: 'S-1-5-32-546',
  PU: 'S-1-5-32-547',
  BO: 'S-1-5-32-551',
  SO: 'S-1-5-32-549',
  AO: 'S-1-5-32-548',
  PO: 'S-1-5-32-550',
  RE: 'S-1-5-32-552',
  RU: 'S-1-5-32-554',
  RD: 'S-1-5-32-555',
  NO: 'S-1-5-32-556',
  MU: 'S-1-5-32-558',
  LU: 'S-1-5-32-559',
  IS: 'S-1-5-32-568',
  CY: 'S-1-5-32-569',
  ER: 'S-1-5-32-573',
  RA: 'S-1-5-32-575',
  ES: 'S-1-5-32-576',
  MS: 'S-1-5-32-577',
  HA: 'S-1-5-32-578',
  AA: 'S-1-5-32-579',
  RM: 'S-1-5-32-580',
  WD: 'S-1-1-0',
  CO: 'S-1-3-0',
  CG: 'S-1-3-1',
  OW: 'S-1-3-4',
  NU: 'S-1-5-2',
  IU: 'S-1-5-4',
  SU: 'S-1-5-6',
  AN: 'S-1-5-7',
  ED: 'S-1-5-9',
  PS: 'S-1-5-10',
  AU: 'S-1-5-11',
  RC: 'S-1-5-12',
  LS: 'S-1-5-19',
  NS: 'S-1-5-20',
  AC: 'S-1-15-2-1',
  LW: 'S-1-16-4096',
  ME: 'S-1-16-8192',
  MP: 'S-1-16-8448',
  HI: 'S-1-16-12288',
  SI: 'S-1-16-16384',
};

const SID_RE = /^S-1-\d{1,15}(?:-\d{1,10}){1,15}$/;

export function isSidString(s: string): boolean {
  return SID_RE.test(s);
}

export type PrincipalKind = 'current-user' | 'system' | 'administrators' | 'other';

/** Classifies SIDs against the token's user SID; numbers other principals in order of appearance. */
export class PrincipalClassifier {
  private readonly others = new Map<string, number>();
  private readonly userSid: string | null;
  constructor(userSid: string | null) {
    this.userSid = userSid;
  }

  kind(sid: string): PrincipalKind {
    if (this.userSid !== null && sid === this.userSid) return 'current-user';
    if (sid === SID_SYSTEM) return 'system';
    if (sid === SID_ADMINISTRATORS) return 'administrators';
    return 'other';
  }

  /** Report label; never the SID itself. */
  label(sid: string): string {
    const k = this.kind(sid);
    if (k === 'current-user') return 'current user';
    if (k === 'system') return 'SYSTEM';
    if (k === 'administrators') return 'Administrators';
    let n = this.others.get(sid);
    if (n === undefined) {
      n = this.others.size + 1;
      this.others.set(sid, n);
    }
    return `other (${n})`;
  }
}

// ---------------------------------------------------------------------------
// Access rights
// ---------------------------------------------------------------------------

export const RIGHT = {
  FILE_DELETE_CHILD: 0x40,
  DELETE: 0x10000,
  READ_CONTROL: 0x20000,
  WRITE_DAC: 0x40000,
  WRITE_OWNER: 0x80000,
  ACCESS_SYSTEM_SECURITY: 0x1000000,
  MAXIMUM_ALLOWED: 0x2000000,
  GENERIC_ALL: 0x10000000,
  GENERIC_EXECUTE: 0x20000000,
  GENERIC_WRITE: 0x40000000,
  GENERIC_READ: 0x80000000,
  FILE_ALL_ACCESS: 0x1f01ff,
} as const;

/** SDDL right tokens (file-system and generic), with their masks. */
const RIGHT_TOKENS: Readonly<Record<string, number>> = {
  GA: RIGHT.GENERIC_ALL,
  GR: RIGHT.GENERIC_READ,
  GW: RIGHT.GENERIC_WRITE,
  GX: RIGHT.GENERIC_EXECUTE,
  RC: RIGHT.READ_CONTROL,
  SD: RIGHT.DELETE,
  WD: RIGHT.WRITE_DAC,
  WO: RIGHT.WRITE_OWNER,
  RP: 0x10,
  WP: 0x20,
  CC: 0x1,
  DC: 0x2,
  LC: 0x4,
  SW: 0x8,
  LO: 0x80,
  DT: 0x40,
  CR: 0x100,
  FA: RIGHT.FILE_ALL_ACCESS,
  FR: 0x120089,
  FW: 0x120116,
  FX: 0x1200a0,
  KA: 0xf003f,
  KR: 0x20019,
  KW: 0x20006,
  KX: 0x20019,
};

/** Mask bits that may appear in a file-system entry: the specific and standard rights, and the generic rights. */
const KNOWN_RIGHTS_MASK = 0x001f01ff | RIGHT.GENERIC_ALL | RIGHT.GENERIC_EXECUTE | RIGHT.GENERIC_WRITE | RIGHT.GENERIC_READ;

export function rightsLabel(mask: number): string {
  if (mask === RIGHT.FILE_ALL_ACCESS) return 'FA';
  for (const [t, m] of Object.entries(RIGHT_TOKENS)) if (m === mask && /^F[RWX]$/.test(t)) return t;
  return `0x${(mask >>> 0).toString(16).padStart(6, '0')}`;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

export type AceKind = 'allow' | 'deny' | 'other';

export interface Ace {
  /** SDDL type token (A, D, OA, XA, ...). */
  type: string;
  kind: AceKind;
  /** Object or inherited-object GUID present (object entry). */
  objectEntry: boolean;
  flags: { OI: boolean; CI: boolean; NP: boolean; IO: boolean; ID: boolean; other: string[] };
  mask: number;
  sid: string;
}

export interface ParsedSecurityDescriptor {
  owner: string | null;
  group: string | null;
  /** null when the descriptor has no D: part. */
  dacl: null | { nullDacl: boolean; protected: boolean; autoInherited: boolean; autoInheritReq: boolean; aces: Ace[] };
}

export type SddlParse = { ok: true; sd: ParsedSecurityDescriptor } | { ok: false; reason: string };

export const MAX_SDDL_LENGTH = 16 * 1024;
const MAX_ACES = 256;
/** Characters allowed in an SDDL string this parser accepts (conditional and resource-attribute entries fall outside and are refused). */
const SDDL_CHARSET = /^[A-Za-z0-9:;()\-_]*$/;
const ACE_FLAG_TOKENS = new Set(['OI', 'CI', 'NP', 'IO', 'ID', 'SA', 'FA', 'TP', 'CR']);

function parseSid(text: string, at: number): { sid: string; next: number } | null {
  if (text.startsWith('S-1-', at)) {
    const m = /^S-1-[0-9-]+/.exec(text.slice(at));
    if (m === null) return null;
    // A SID followed directly by an alias-looking section would be ambiguous; SDDL separators make this safe.
    const sid = m[0].replace(/-+$/, '');
    if (!isSidString(sid)) return null;
    return { sid, next: at + sid.length };
  }
  const alias = text.slice(at, at + 2);
  const sid = SID_ALIASES[alias];
  if (sid === undefined) return null;
  return { sid, next: at + 2 };
}

function parseSidField(field: string): string | null {
  const r = parseSid(field, 0);
  return r === null || r.next !== field.length ? null : r.sid;
}

function parseRights(field: string): number | null {
  if (field.length === 0) return null;
  if (/^0[xX][0-9a-fA-F]{1,8}$/.test(field)) return Number.parseInt(field.slice(2), 16) >>> 0;
  if (/^[0-9]{1,10}$/.test(field)) {
    const n = Number(field);
    return n <= 0xffffffff ? n >>> 0 : null;
  }
  if (field.length % 2 !== 0) return null;
  let mask = 0;
  for (let i = 0; i < field.length; i += 2) {
    const m = RIGHT_TOKENS[field.slice(i, i + 2)];
    if (m === undefined) return null;
    mask = (mask | m) >>> 0;
  }
  return mask;
}

function parseAce(body: string): Ace | null {
  const parts = body.split(';');
  if (parts.length !== 6) return null; // conditional or resource-attribute entries carry more fields
  const [type, flagText, rightsText, objGuid, inhGuid, sidText] = parts as [string, string, string, string, string, string];
  if (!/^[A-Z]{1,2}$/.test(type)) return null;
  if (flagText.length % 2 !== 0) return null;
  const flags: Ace['flags'] = { OI: false, CI: false, NP: false, IO: false, ID: false, other: [] };
  for (let i = 0; i < flagText.length; i += 2) {
    const f = flagText.slice(i, i + 2);
    if (!ACE_FLAG_TOKENS.has(f)) return null;
    if (f === 'OI' || f === 'CI' || f === 'NP' || f === 'IO' || f === 'ID') flags[f] = true;
    else flags.other.push(f);
  }
  const mask = parseRights(rightsText);
  if (mask === null) return null;
  if (!/^[0-9A-Fa-f-]*$/.test(objGuid) || !/^[0-9A-Fa-f-]*$/.test(inhGuid)) return null;
  const sid = parseSidField(sidText);
  if (sid === null) return null;
  const objectEntry = objGuid.length > 0 || inhGuid.length > 0;
  const kind: AceKind = objectEntry ? 'other' : type === 'A' ? 'allow' : type === 'D' ? 'deny' : 'other';
  return { type, kind, objectEntry, flags, mask, sid };
}

/** Strict SDDL parser. Anything it does not fully understand is a failure (G1). */
export function parseSddl(text: string): SddlParse {
  if (typeof text !== 'string' || text.length === 0) return { ok: false, reason: 'empty security descriptor' };
  if (text.length > MAX_SDDL_LENGTH) return { ok: false, reason: 'security descriptor too long' };
  if (!SDDL_CHARSET.test(text)) return { ok: false, reason: 'security descriptor holds characters this strict parser does not accept (for example a conditional entry)' };
  let at = 0;
  let owner: string | null = null;
  let group: string | null = null;
  let dacl: ParsedSecurityDescriptor['dacl'] = null;
  if (text.startsWith('O:', at)) {
    const r = parseSid(text, at + 2);
    if (r === null) return { ok: false, reason: 'owner SID not parseable' };
    owner = r.sid;
    at = r.next;
  }
  if (text.startsWith('G:', at)) {
    const r = parseSid(text, at + 2);
    if (r === null) return { ok: false, reason: 'group SID not parseable' };
    group = r.sid;
    at = r.next;
  }
  if (text.startsWith('D:', at)) {
    at += 2;
    if (text.startsWith('NO_ACCESS_CONTROL', at)) {
      dacl = { nullDacl: true, protected: false, autoInherited: false, autoInheritReq: false, aces: [] };
      at += 'NO_ACCESS_CONTROL'.length;
    } else {
      let prot = false;
      let ai = false;
      let ar = false;
      for (;;) {
        if (text.startsWith('P', at) && !prot) {
          prot = true;
          at += 1;
        } else if (text.startsWith('AI', at) && !ai) {
          ai = true;
          at += 2;
        } else if (text.startsWith('AR', at) && !ar) {
          ar = true;
          at += 2;
        } else break;
      }
      const aces: Ace[] = [];
      while (text[at] === '(') {
        const end = text.indexOf(')', at);
        if (end < 0) return { ok: false, reason: 'unterminated access-control entry (truncated?)' };
        const body = text.slice(at + 1, end);
        if (body.includes('(')) return { ok: false, reason: 'nested parentheses in an access-control entry' };
        const ace = parseAce(body);
        if (ace === null) return { ok: false, reason: 'access-control entry not parseable' };
        aces.push(ace);
        if (aces.length > MAX_ACES) return { ok: false, reason: 'too many access-control entries' };
        at = end + 1;
      }
      dacl = { nullDacl: false, protected: prot, autoInherited: ai, autoInheritReq: ar, aces };
    }
  }
  if (text.startsWith('S:', at)) return { ok: false, reason: 'a SACL part was not expected (the probe does not read audit settings)' };
  if (at !== text.length) return { ok: false, reason: 'unexpected text after the parsed security descriptor (truncated or malformed)' };
  return { ok: true, sd: { owner, group, dacl } };
}

// ---------------------------------------------------------------------------
// Verdicts
// ---------------------------------------------------------------------------

export type ContractId = 'A' | 'B' | 'C' | 'D';
export type ContractOutcome = 'MET' | 'NOT_MET' | 'UNCERTAIN' | 'NOT_EVALUATED';
export type ConfidentialityVerdict = 'PRIVATE' | 'NOT_PRIVATE' | 'UNCERTAIN' | 'NOT_EVALUATED';
export type UsabilityVerdict = 'USABLE' | 'NOT_USABLE' | 'UNCERTAIN' | 'NOT_EVALUATED';
export type OwnerVerdict = 'CURRENT_USER' | 'ADMINISTRATORS' | 'SYSTEM' | 'OTHER' | 'UNCERTAIN' | 'NOT_EVALUATED' | 'NOT_APPLICABLE';

/** One entry as reported: principal class only, never a SID. */
export interface ReportedAce {
  principal: string;
  type: string;
  rights: string;
  flags: string;
  inherited: boolean;
}

export interface ContractResult {
  contract: ContractId;
  outcome: ContractOutcome;
  confidentiality: ConfidentialityVerdict;
  usability: UsabilityVerdict;
  owner: OwnerVerdict;
  protectedDacl: boolean | null;
  entries: ReportedAce[];
  /** Rule identifiers and short reasons, for example "G6: an entry for other (1)". */
  findings: string[];
}

export interface TokenInfo {
  userSid: string;
  groupSids: string[];
  elevated: boolean;
}

export interface EvaluationContext {
  /** null when the token could not be read: every owner and access verdict is UNCERTAIN. */
  token: TokenInfo | null;
}

export function notEvaluated(contract: ContractId, why: string, outcome: ContractOutcome = 'NOT_EVALUATED'): ContractResult {
  const v = outcome === 'UNCERTAIN' ? 'UNCERTAIN' : 'NOT_EVALUATED';
  return { contract, outcome, confidentiality: v, usability: v, owner: v, protectedDacl: null, entries: [], findings: [why] };
}

function flagText(a: Ace): string {
  return `${a.flags.OI ? 'OI' : ''}${a.flags.CI ? 'CI' : ''}${a.flags.NP ? 'NP' : ''}${a.flags.IO ? 'IO' : ''}${a.flags.ID ? 'ID' : ''}${a.flags.other.join('')}`;
}

function ownerVerdict(sid: string | null, pc: PrincipalClassifier): OwnerVerdict {
  if (sid === null) return 'UNCERTAIN';
  const k = pc.kind(sid);
  return k === 'current-user' ? 'CURRENT_USER' : k === 'administrators' ? 'ADMINISTRATORS' : k === 'system' ? 'SYSTEM' : 'OTHER';
}

function reportAces(aces: readonly Ace[], pc: PrincipalClassifier): ReportedAce[] {
  return aces.map((a) => ({ principal: pc.label(a.sid), type: a.type, rights: rightsLabel(a.mask), flags: flagText(a), inherited: a.flags.ID }));
}

/** Common evaluation of G1 to G7 (and G8 via the token) before contract-specific checks. */
interface Common {
  parsed: ParsedSecurityDescriptor;
  pc: PrincipalClassifier;
  result: ContractResult;
  done: boolean;
}

function common(contract: ContractId, sddl: string | null, ctx: EvaluationContext): Common | ContractResult {
  if (ctx.token === null) return notEvaluated(contract, 'Token information unavailable (probe did not report it); owner and access not evaluated.', 'UNCERTAIN');
  if (ctx.token.elevated) return notEvaluated(contract, 'I-2: the token is elevated; owner and access were not evaluated (an elevated run can never establish a usable work root).', 'UNCERTAIN');
  if (sddl === null) return notEvaluated(contract, 'G1: the security descriptor was not read.', 'UNCERTAIN');
  const p = parseSddl(sddl);
  if (!p.ok) return notEvaluated(contract, `G1: ${p.reason}.`, 'UNCERTAIN');
  const pc = new PrincipalClassifier(ctx.token.userSid);
  const sd = p.sd;
  const result: ContractResult = { contract, outcome: 'MET', confidentiality: 'PRIVATE', usability: 'USABLE', owner: ownerVerdict(sd.owner, pc), protectedDacl: sd.dacl === null ? null : sd.dacl.protected, entries: sd.dacl === null ? [] : reportAces(sd.dacl.aces, pc), findings: [] };
  if (sd.dacl === null) return { ...result, outcome: 'UNCERTAIN', confidentiality: 'UNCERTAIN', usability: 'UNCERTAIN', findings: ['G2: no DACL in the security descriptor.'] };
  if (sd.owner === null) return { ...result, outcome: 'UNCERTAIN', confidentiality: 'UNCERTAIN', usability: 'UNCERTAIN', owner: 'UNCERTAIN', findings: ['G7: owner not present in the security descriptor.'] };
  if (sd.dacl.nullDacl) return { ...result, outcome: 'NOT_MET', confidentiality: 'NOT_PRIVATE', usability: 'NOT_EVALUATED', findings: ['G3: null DACL (grants everyone full access).'] };
  if (sd.dacl.aces.length === 0) return { ...result, outcome: 'NOT_MET', confidentiality: 'PRIVATE', usability: 'NOT_USABLE', findings: ['G4: empty DACL (grants nobody access).'] };
  return { parsed: sd, pc, result, done: false };
}

function isCommon(x: Common | ContractResult): x is Common {
  return (x as Common).parsed !== undefined;
}

/** G5, G6 and G7 on top of the common checks; sets c.done when evaluation must stop (G5). */
function entryRules(c: Common): void {
  const r = c.result;
  const sd = c.parsed;
  const aces = sd.dacl!.aces;
  const nonAllow = aces.filter((a) => a.kind !== 'allow');
  if (nonAllow.length > 0) {
    // G5: never evaluated or worked around.
    r.outcome = 'UNCERTAIN';
    r.confidentiality = 'UNCERTAIN';
    r.usability = 'UNCERTAIN';
    r.findings.push(`G5: ${nonAllow.length} entr${nonAllow.length === 1 ? 'y is' : 'ies are'} not a plain allow entry (${[...new Set(nonAllow.map((a) => (a.objectEntry ? `${a.type} object` : a.type)))].join(', ')}); not evaluated.`);
    c.done = true;
    return;
  }
  const others = aces.filter((a) => c.pc.kind(a.sid) === 'other');
  if (others.length > 0) {
    r.outcome = 'NOT_MET';
    r.confidentiality = 'NOT_PRIVATE';
    r.findings.push(`G6: entr${others.length === 1 ? 'y' : 'ies'} for ${[...new Set(others.map((a) => c.pc.label(a.sid)))].join(', ')}.`);
  }
  const badRights = aces.filter((a) => (a.mask & ~KNOWN_RIGHTS_MASK) !== 0);
  if (badRights.length > 0) {
    r.outcome = r.outcome === 'NOT_MET' ? 'NOT_MET' : 'UNCERTAIN';
    if (r.confidentiality === 'PRIVATE') r.confidentiality = 'UNCERTAIN';
    if (r.usability === 'USABLE') r.usability = 'UNCERTAIN';
    r.findings.push('G5: an entry carries rights outside the file-system set (for example MAXIMUM_ALLOWED); not evaluated.');
  }
  const ownerKind = c.pc.kind(sd.owner!);
  if (ownerKind !== 'current-user') {
    r.outcome = 'NOT_MET';
    if (ownerKind === 'other') r.confidentiality = 'NOT_PRIVATE';
    r.usability = 'NOT_USABLE';
    r.findings.push(`G7: owner is ${c.pc.label(sd.owner!)}, not the current user${ownerKind === 'administrators' ? ' (as an elevated token sets)' : ''}.`);
  }
}

const TRUSTED: readonly PrincipalKind[] = ['current-user', 'system', 'administrators'];

/** Contract A: the work root. Protected; exactly three explicit FA OICI entries; nothing inherited. */
export function evaluateContractA(sddl: string | null, ctx: EvaluationContext): ContractResult {
  const c0 = common('A', sddl, ctx);
  if (!isCommon(c0)) return c0;
  const c = c0;
  entryRules(c);
  if (c.done) return c.result;
  const r = c.result;
  const dacl = c.parsed.dacl!;
  if (!dacl.protected) {
    r.outcome = 'NOT_MET';
    r.confidentiality = r.confidentiality === 'PRIVATE' ? 'NOT_PRIVATE' : r.confidentiality;
    r.findings.push('Contract A: the DACL is not protected (D:P), so entries of the parent folder can be inherited.');
  }
  const inherited = dacl.aces.filter((a) => a.flags.ID);
  if (inherited.length > 0) {
    r.outcome = 'NOT_MET';
    r.findings.push(`Contract A: ${inherited.length} inherited entr${inherited.length === 1 ? 'y' : 'ies'} on the work root.`);
  }
  for (const kind of TRUSTED) {
    const mine = dacl.aces.filter((a) => c.pc.kind(a.sid) === kind && !a.flags.ID);
    const label = kind === 'current-user' ? 'current user' : kind === 'system' ? 'SYSTEM' : 'Administrators';
    const exact = mine.length === 1 && mine[0]!.mask === RIGHT.FILE_ALL_ACCESS && mine[0]!.flags.OI && mine[0]!.flags.CI && !mine[0]!.flags.IO && !mine[0]!.flags.NP && mine[0]!.flags.other.length === 0;
    if (!exact) {
      r.outcome = 'NOT_MET';
      r.findings.push(`Contract A: ${mine.length === 0 ? 'no explicit entry' : mine.length > 1 ? 'more than one explicit entry' : 'the explicit entry is not exactly Full control with OICI (no IO, no NP)'} for ${label}.`);
      if (kind === 'current-user') r.usability = 'NOT_USABLE';
    }
  }
  if (r.outcome === 'MET' && dacl.aces.length !== 3) {
    r.outcome = 'NOT_MET';
    r.findings.push('Contract A: not exactly three entries.');
  }
  if (r.findings.length === 0) r.findings.push('Contract A met: owner current user; protected DACL; exactly three explicit Full control OICI entries (current user, SYSTEM, Administrators).');
  return r;
}

/** Contracts B (attempts\) and C (attempt folders): inheritance on; no explicit entries; exactly three inherited FA OICI entries. */
export function evaluateInheritedContract(contract: 'B' | 'C', sddl: string | null, ctx: EvaluationContext): ContractResult {
  const c0 = common(contract, sddl, ctx);
  if (!isCommon(c0)) return c0;
  const c = c0;
  entryRules(c);
  if (c.done) return c.result;
  const r = c.result;
  const dacl = c.parsed.dacl!;
  if (dacl.protected) {
    r.outcome = 'NOT_MET';
    r.findings.push(`Contract ${contract}: the DACL is protected; it must inherit from the work root.`);
  }
  const explicit = dacl.aces.filter((a) => !a.flags.ID);
  if (explicit.length > 0) {
    r.outcome = 'NOT_MET';
    r.findings.push(`Contract ${contract}: ${explicit.length} explicit entr${explicit.length === 1 ? 'y' : 'ies'} (none allowed).`);
  }
  for (const kind of TRUSTED) {
    const mine = dacl.aces.filter((a) => c.pc.kind(a.sid) === kind && a.flags.ID);
    const label = kind === 'current-user' ? 'current user' : kind === 'system' ? 'SYSTEM' : 'Administrators';
    const exact = mine.length === 1 && mine[0]!.mask === RIGHT.FILE_ALL_ACCESS && mine[0]!.flags.OI && mine[0]!.flags.CI && !mine[0]!.flags.IO && !mine[0]!.flags.NP && mine[0]!.flags.other.length === 0;
    if (!exact) {
      r.outcome = 'NOT_MET';
      r.findings.push(`Contract ${contract}: ${mine.length === 0 ? 'no inherited entry' : mine.length > 1 ? 'more than one inherited entry' : 'the inherited entry is not exactly Full control with OICI'} for ${label}.`);
      if (kind === 'current-user') r.usability = 'NOT_USABLE';
    }
  }
  if (r.outcome === 'MET' && dacl.aces.length !== 3) {
    r.outcome = 'NOT_MET';
    r.findings.push(`Contract ${contract}: not exactly three inherited entries (unexpected inherited access).`);
  }
  if (r.findings.length === 0) r.findings.push(`Contract ${contract} met: owner current user; inheritance enabled; exactly three inherited Full control OICI entries (current user, SYSTEM, Administrators).`);
  return r;
}

export type HomePrivacy = 'PRIVATE' | 'NOT_PRIVATE' | 'NOT_USABLE' | 'UNCERTAIN' | 'NOT_EVALUATED' | 'NOT_APPLICABLE';

/**
 * Contract D: a dedicated provider home (read-only; never repaired).
 * Owner current user; protection tolerated; allow entries for the current
 * user, SYSTEM and Administrators only, explicit or inherited; the current
 * user holds Full control on an entry that applies to the folder itself.
 */
export function evaluateContractD(sddl: string | null, ctx: EvaluationContext): ContractResult & { privacy: HomePrivacy } {
  const c0 = common('D', sddl, ctx);
  if (!isCommon(c0)) return { ...c0, privacy: c0.outcome === 'NOT_MET' ? (c0.confidentiality === 'NOT_PRIVATE' ? 'NOT_PRIVATE' : 'NOT_USABLE') : 'UNCERTAIN' };
  const c = c0;
  entryRules(c);
  const r = c.result;
  if (c.done) return { ...r, privacy: 'UNCERTAIN' };
  const dacl = c.parsed.dacl!;
  const userFull = dacl.aces.some((a) => c.pc.kind(a.sid) === 'current-user' && !a.flags.IO && (a.mask === RIGHT.FILE_ALL_ACCESS || (a.mask & RIGHT.GENERIC_ALL) !== 0));
  if (!userFull) {
    r.outcome = 'NOT_MET';
    r.usability = 'NOT_USABLE';
    r.findings.push('Contract D: the current user has no Full control entry that applies to the home itself.');
  }
  if (r.findings.length === 0) r.findings.push('Contract D met: owner current user; entries only for the current user, SYSTEM and Administrators; current user Full control.');
  const privacy: HomePrivacy = r.confidentiality === 'NOT_PRIVATE' ? 'NOT_PRIVATE' : r.outcome === 'UNCERTAIN' ? 'UNCERTAIN' : r.outcome === 'NOT_MET' ? 'NOT_USABLE' : 'PRIVATE';
  return { ...r, privacy };
}

// ---------------------------------------------------------------------------
// G9: ancestors
// ---------------------------------------------------------------------------

export type AncestorRightsVerdict = 'PASS' | 'FAIL' | 'UNCERTAIN' | 'NOT_EVALUATED';

export interface AncestorRightsResult {
  verdict: AncestorRightsVerdict;
  owner: string | null;
  findings: string[];
}

const G9_RIGHTS = RIGHT.DELETE | RIGHT.WRITE_DAC | RIGHT.WRITE_OWNER | RIGHT.GENERIC_ALL;

/**
 * G9 on one ancestor of the work root (the parent and every folder above it
 * to the drive root). Each ancestor is the parent of the next folder down,
 * so FILE_DELETE_CHILD is checked on every one. Inherit-only entries apply
 * only to children and are ignored for the ancestor itself. Deny entries
 * can only take rights away and are ignored here; any other entry type that
 * could grant rights to another principal makes the result UNCERTAIN.
 *
 * Not covered (reported, ADR-007 section 5.5): the implicit rights of the
 * ancestor's owner, privileges, and group membership.
 */
export function evaluateAncestorRights(sddl: string | null, ctx: EvaluationContext): AncestorRightsResult {
  if (ctx.token === null) return { verdict: 'UNCERTAIN', owner: null, findings: ['Token information unavailable; ancestor rights not evaluated.'] };
  if (ctx.token.elevated) return { verdict: 'UNCERTAIN', owner: null, findings: ['I-2: elevated token; ancestor rights not evaluated.'] };
  if (sddl === null) return { verdict: 'UNCERTAIN', owner: null, findings: ['G1: the security descriptor was not read.'] };
  const p = parseSddl(sddl);
  if (!p.ok) return { verdict: 'UNCERTAIN', owner: null, findings: [`G1: ${p.reason}.`] };
  const pc = new PrincipalClassifier(ctx.token.userSid);
  const owner = p.sd.owner === null ? null : pc.label(p.sd.owner);
  if (p.sd.dacl === null) return { verdict: 'UNCERTAIN', owner, findings: ['G2: no DACL.'] };
  if (p.sd.dacl.nullDacl) return { verdict: 'FAIL', owner, findings: ['G9: null DACL on an ancestor (everyone may delete or replace it).'] };
  const findings: string[] = [];
  let verdict: AncestorRightsVerdict = 'PASS';
  const DANGER = G9_RIGHTS | RIGHT.FILE_DELETE_CHILD;
  for (const a of p.sd.dacl.aces) {
    if (a.flags.IO) continue;
    if (a.kind === 'deny') continue;
    if (TRUSTED.includes(pc.kind(a.sid))) continue;
    if (a.kind === 'other') {
      if ((a.mask & DANGER) !== 0 || (a.mask & ~KNOWN_RIGHTS_MASK) !== 0) {
        verdict = verdict === 'FAIL' ? 'FAIL' : 'UNCERTAIN';
        findings.push(`G9: ${a.type}${a.objectEntry ? ' object' : ''} entry for ${pc.label(a.sid)} with replacement rights; not evaluated.`);
      }
      continue;
    }
    const hits: string[] = [];
    if ((a.mask & RIGHT.DELETE) !== 0) hits.push('DELETE');
    if ((a.mask & RIGHT.WRITE_DAC) !== 0) hits.push('WRITE_DAC');
    if ((a.mask & RIGHT.WRITE_OWNER) !== 0) hits.push('WRITE_OWNER');
    if ((a.mask & RIGHT.GENERIC_ALL) !== 0) hits.push('GENERIC_ALL');
    if ((a.mask & RIGHT.FILE_DELETE_CHILD) !== 0) hits.push('FILE_DELETE_CHILD');
    if ((a.mask & ~KNOWN_RIGHTS_MASK) !== 0) {
      verdict = verdict === 'FAIL' ? 'FAIL' : 'UNCERTAIN';
      findings.push(`G9: entry for ${pc.label(a.sid)} carries rights outside the file-system set; not evaluated.`);
    }
    if (hits.length > 0) {
      verdict = 'FAIL';
      findings.push(`G9: ${pc.label(a.sid)} holds ${hits.join(', ')}${a.flags.ID ? ' (inherited)' : ''}.`);
    }
  }
  if (findings.length === 0) findings.push('G9 passed: no other principal holds DELETE, WRITE_DAC, WRITE_OWNER, Full control or FILE_DELETE_CHILD (inherit-only entries ignored).');
  return { verdict, owner, findings };
}

// ---------------------------------------------------------------------------
// 005B.3D: ancestor owner class (Architect finding A-3A-1)
// ---------------------------------------------------------------------------

/** TrustedInstaller (NT SERVICE\TrustedInstaller). Accepted as an ancestor owner; S3-W21 must confirm it on Eric's PC. */
export const SID_TRUSTED_INSTALLER = 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464';

export type OwnerClass = 'current-user' | 'system' | 'administrators' | 'trusted-installer' | 'other' | 'unknown';

/**
 * The owner class of an ancestor from its SDDL (never the SID itself in a
 * report). 'unknown' when the token, the descriptor or its owner is not
 * available, or the token is elevated (I-2): an unknown class is never
 * treated as trusted.
 */
export function ancestorOwnerClass(sddl: string | null, ctx: EvaluationContext): OwnerClass {
  if (ctx.token === null || ctx.token.elevated || sddl === null) return 'unknown';
  const p = parseSddl(sddl);
  if (!p.ok || p.sd.owner === null) return 'unknown';
  if (p.sd.owner === SID_TRUSTED_INSTALLER) return 'trusted-installer';
  const k = new PrincipalClassifier(ctx.token.userSid).kind(p.sd.owner);
  return k === 'current-user' ? 'current-user' : k === 'system' ? 'system' : k === 'administrators' ? 'administrators' : 'other';
}

/**
 * The accepted ancestor owner set (proposal section 8, A-3A-1): the current
 * user, SYSTEM, Administrators or TrustedInstaller. Applied wherever journal
 * ownership success depends on an ancestor chain (005B.3D): the work root's
 * ancestors before journal-derived OK, and the journal chain's ancestors
 * (contract J). Not applied to S2's G9 otherwise (unchanged).
 */
export function ownerClassAllowed(c: OwnerClass): 'allowed' | 'outside-allowed-set' | 'unknown' {
  if (c === 'unknown') return 'unknown';
  return c === 'other' ? 'outside-allowed-set' : 'allowed';
}
