/**
 * Read-only file and system metadata for the readiness diagnostic.
 *
 * On Windows one Windows PowerShell 5.1 process (from its absolute system
 * path, never from PATH) reads, for each candidate file:
 *   - the Authenticode signature (Get-AuthenticodeSignature), and
 *   - the version resource (Get-Item ... .VersionInfo),
 * and, for the system: the current token's elevation, the Smart App Control
 * registry value and the Windows build values from the registry.
 *
 * Assignment 005B.2B (step S2, ADR-007 section 5.1) adds, in the SAME single
 * process, an optional read-only security section. Since 005B.2C (Architect
 * finding A-019-01) it is an ordered tree walk: the request lists nodes root
 * to leaf, each with the index of its parent node. A node is inspected only
 * when its parent node was established as a plain directory (attributes
 * read, Directory set, ReparsePoint clear); otherwise it is reported as
 * skipped and not touched. For an inspected node: first its attributes
 * (Get-Item -Force, which does not follow a link); only for a directory whose
 * ReparsePoint attribute is clear and only when the node asks for it, its
 * security descriptor as SDDL (Get-Acl). Files are never opened, and their
 * access lists are read only for a node that sets fileAcl (005B.3D: the
 * work-root journal, contract J) when it is a plain file and not a reparse
 * point; Get-Acl reads the security descriptor, never the content.
 * Once per run: the volume type and format of the work root's drive
 * (System.IO.DriveInfo) and the current token's user and group SIDs.
 * Nothing is created, changed, followed or elevated.
 *
 * None of these operations executes the candidate file. The candidate paths
 * are passed as JSON data in one environment variable, never spliced into
 * the script text. The PowerShell child gets a minimal environment with no
 * credential or provider-specific variable. Cmdlets are module-qualified so
 * a user module cannot shadow them; -NoProfile keeps profile scripts out.
 *
 * This is the only module of the readiness diagnostic that starts a process.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { isDenylistedName } from '../m0/billing-guard.ts';
import { isValidNumericSid, resolveDescriptorSids, type DescriptorView } from './sddl-resolution.ts';

export interface FileProbeResult {
  signatureStatus: string | null;
  signerSubject: string | null;
  timestamped: boolean | null;
  fileVersion: string | null;
  productVersion: string | null;
  companyName: string | null;
  productName: string | null;
  originalFilename: string | null;
  error: string | null;
}

export interface SystemProbeResult {
  elevated: boolean | null;
  smartAppControlRaw: number | null;
  currentBuild: string | null;
  ubr: number | null;
  displayVersion: string | null;
  editionId: string | null;
}

/**
 * Read-only security request (005B.2B; tree form since 005B.2C). Nodes are
 * validated before they reach the probe (validateSecurityRequest) and travel
 * as JSON data only.
 */
export interface SecurityProbeRequest {
  /**
   * Folders and files to inspect, parents before children. parent is the
   * index of the parent node (-1 only for a drive root). The probe inspects
   * a node only when its parent node is a plain directory. acl: read the
   * node's access list when it is a plain directory (only where a rule
   * needs it; parent folders of the homes, for example, give attributes only).
   * fileAcl (005B.3D, contract J): read the node's access list when it is a
   * plain file that is not a reparse point (the work-root journal only).
   * Absent means false; Get-Acl reads the security descriptor, never content.
   */
  nodes: { path: string; parent: number; acl: boolean; fileAcl?: boolean }[];
  /** Drive root of the work root (for example "C:\\"), or null. */
  volumeRoot: string | null;
}

/** Codes the probe may report for one node (anything else is malformed). */
export const SECURITY_PATH_ERRORS = ['not-found', 'reparse-point', 'attributes-unavailable', 'acl-unavailable', 'skipped-unverified-parent'] as const;
export type SecurityPathError = (typeof SECURITY_PATH_ERRORS)[number];

export interface SecurityPathResult {
  /** FileAttributes as a number (ReparsePoint = 0x400, Directory = 0x10), or null when not read. */
  attributes: number | null;
  /**
   * SDDL text of a plain directory (or of a fileAcl file); null when not
   * read (always null for a reparse point). Since 005B.3F.3H (A-033-01) a
   * relative alias (for example LA) is already replaced by the numeric SID
   * the same descriptor holds at that position, and the text has been
   * checked against the descriptor's numeric view (resolveDescriptorSids);
   * a text the strict parser refuses is passed on unchanged so that its
   * refusal stands. The numeric view itself never leaves this module.
   */
  sddl: string | null;
  error: SecurityPathError | null;
}

export interface SecurityProbeResult {
  token: { userSid: string; groupSids: string[]; elevated: boolean } | null;
  volume: { driveType: string; driveFormat: string | null } | null;
  /** One entry per requested node, in order; null for an entry that was missing or malformed. */
  paths: (SecurityPathResult | null)[];
  /** Why the section (or part of it) is unusable; null when it parsed cleanly. */
  error: string | null;
}

export interface ProbeOutput {
  files: (FileProbeResult | null)[];
  system: SystemProbeResult | null;
  /** Present only when a security request was made; null when the probe could not answer it. */
  security?: SecurityProbeResult | null;
  error: string | null;
}

export interface MetadataProbe {
  readonly name: string;
  readonly available: boolean;
  probe(files: readonly string[], security?: SecurityProbeRequest): Promise<ProbeOutput>;
}

/** Used where no metadata method exists (non-Windows). Reports everything as unavailable. */
export const NULL_PROBE: MetadataProbe = {
  name: 'none (not Windows)',
  available: false,
  probe: async (files, security) => ({ files: files.map(() => null), system: null, ...(security !== undefined ? { security: null } : {}), error: 'metadata probe not available on this platform' }),
};

/** FileAttributes.ReparsePoint. */
export const ATTRIBUTE_REPARSE_POINT = 0x400;
/** FileAttributes.Directory. */
export const ATTRIBUTE_DIRECTORY = 0x10;

const MAX_SECURITY_NODES = 128;
const MAX_PROBE_PATH_LENGTH = 260;

/** A drive-letter absolute path without device, UNC, stream or wildcard syntax, safe to pass as probe data. */
export function isProbeSafePath(p: string): boolean {
  if (typeof p !== 'string' || p.length < 3 || p.length > MAX_PROBE_PATH_LENGTH) return false;
  if (!/^[A-Za-z]:\\/.test(p)) return false;
  if (/[\x00-\x1f"*?<>|]/.test(p)) return false;
  if (p.indexOf(':', 2) !== -1) return false;
  if (p.includes('/') || /\\\\/.test(p.slice(2))) return false;
  return true;
}

/** Strict input validation: returns a reason, or null when the request may be sent. */
export function validateSecurityRequest(r: SecurityProbeRequest): string | null {
  if (!Array.isArray(r.nodes) || r.nodes.length > MAX_SECURITY_NODES) return 'too many nodes';
  const seen = new Set<string>();
  for (let i = 0; i < r.nodes.length; i++) {
    const n = r.nodes[i]!;
    if (typeof n !== 'object' || n === null || !isProbeSafePath(n.path)) return 'a path is not a plain drive-letter absolute path';
    if (!Number.isInteger(n.parent) || n.parent < -1 || n.parent >= i) return 'a node does not follow its parent';
    if (typeof n.acl !== 'boolean') return 'a node does not say whether its access list is needed';
    if (n.fileAcl !== undefined && typeof n.fileAcl !== 'boolean') return 'a node does not say whether a file access list is needed';
    const isDriveRoot = /^[A-Za-z]:\\$/.test(n.path);
    if (n.parent === -1 ? !isDriveRoot : isDriveRoot) return 'only a drive root may be a root node';
    if (n.parent >= 0 && path.win32.dirname(n.path).toLowerCase() !== r.nodes[n.parent]!.path.toLowerCase()) return 'a node is not a direct child of its parent node';
    const k = n.path.toLowerCase();
    if (seen.has(k)) return 'duplicate node';
    seen.add(k);
  }
  if (r.volumeRoot !== null && !/^[A-Za-z]:\\$/.test(r.volumeRoot)) return 'invalid volume root';
  return null;
}

export interface ProcessRunResult {
  code: number | null;
  stdout: string;
  timedOut: boolean;
  spawnError: string | null;
}

/** Runs one fixed system executable. Injectable so tests can record what would be run. */
export type ProcessRunner = (executable: string, args: readonly string[], env: Record<string, string>, timeoutMs: number) => Promise<ProcessRunResult>;

const MAX_STDOUT = 1024 * 1024;

export const defaultRunner: ProcessRunner = (executable, args, env, timeoutMs) =>
  new Promise((resolve) => {
    let stdout = '';
    let done = false;
    const finish = (r: ProcessRunResult): void => {
      if (done) return;
      done = true;
      resolve(r);
    };
    let child;
    try {
      child = spawn(executable, [...args], { env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (e) {
      finish({ code: null, stdout: '', timedOut: false, spawnError: (e as Error).message });
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      finish({ code: null, stdout, timedOut: true, spawnError: null });
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      if (stdout.length < MAX_STDOUT) stdout += d;
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      finish({ code: null, stdout, timedOut: false, spawnError: e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish({ code, stdout, timedOut: false, spawnError: null });
    });
  });

export const PROBE_INPUT_VARIABLE = 'BOARDROOM_READINESS_PROBE_INPUT';

/**
 * One access-list read (005B.3F.3H, A-033-01), used for a plain directory
 * that asks for its access list and for a plain file that sets fileAcl.
 * Get-Acl is called once; the SDDL text and the numeric view both come from
 * that one object: Sddl, and a RawSecurityDescriptor built from the same
 * object's binary form (control flags, owner, group and every DACL entry in
 * order, with numeric SIDs exactly as the descriptor holds them; an entry
 * without a plain mask and SID is listed with nulls, never dropped). No SID
 * is translated or looked up. Any failure leaves neither part and reports
 * acl-unavailable.
 */
const ACL_READ = [
  'try {',
  '$acl = Microsoft.PowerShell.Security\\Get-Acl -LiteralPath ([string]$n.path);',
  '$t = [string]$acl.Sddl;',
  '$sd = [System.Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0);',
  '$d = [ordered]@{ control = [int]$sd.ControlFlags; owner = $null; group = $null; aces = $null };',
  'if ($null -ne $sd.Owner) { $d.owner = [string]$sd.Owner.Value };',
  'if ($null -ne $sd.Group) { $d.group = [string]$sd.Group.Value };',
  'if ($null -ne $sd.DiscretionaryAcl) { $l = New-Object System.Collections.ArrayList; foreach ($e in $sd.DiscretionaryAcl) { $x = [ordered]@{ type = [int]$e.AceType; flags = [int]$e.AceFlags; mask = $null; sid = $null }; if ($e -is [System.Security.AccessControl.KnownAce]) { $x.mask = [int]$e.AccessMask; $x.sid = [string]$e.SecurityIdentifier.Value }; [void]$l.Add($x) }; $d.aces = $l.ToArray() };',
  '$r.sddl = $t; $r.descriptor = $d',
  "} catch { $r.sddl = $null; $r.descriptor = $null; $r.error = 'acl-unavailable' }",
].join(' ');

/** Fixed probe script. Inputs arrive only through PROBE_INPUT_VARIABLE as JSON. */
export const PROBE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  `$in = [Environment]::GetEnvironmentVariable('${PROBE_INPUT_VARIABLE}') | Microsoft.PowerShell.Utility\\ConvertFrom-Json`,
  '$files = New-Object System.Collections.ArrayList',
  'foreach ($p in @($in.files)) {',
  '  $r = [ordered]@{ signatureStatus = $null; signerSubject = $null; timestamped = $null; fileVersion = $null; productVersion = $null; companyName = $null; productName = $null; originalFilename = $null; error = $null }',
  '  try {',
  '    $s = Microsoft.PowerShell.Security\\Get-AuthenticodeSignature -LiteralPath $p',
  '    $r.signatureStatus = [string]$s.Status',
  '    if ($s.SignerCertificate) { $r.signerSubject = [string]$s.SignerCertificate.Subject }',
  '    $r.timestamped = [bool]$s.TimeStamperCertificate',
  "  } catch { $r.error = 'signature-unavailable' }",
  '  try {',
  '    $v = (Microsoft.PowerShell.Management\\Get-Item -LiteralPath $p).VersionInfo',
  '    $r.fileVersion = $v.FileVersion; $r.productVersion = $v.ProductVersion; $r.companyName = $v.CompanyName',
  '    $r.productName = $v.ProductName; $r.originalFilename = $v.OriginalFilename',
  "  } catch { if ($r.error) { $r.error = 'metadata-unavailable' } else { $r.error = 'version-unavailable' } }",
  '  [void]$files.Add($r)',
  '}',
  '$sys = [ordered]@{ elevated = $null; smartAppControlRaw = $null; currentBuild = $null; ubr = $null; displayVersion = $null; editionId = $null }',
  'try { $id = [Security.Principal.WindowsIdentity]::GetCurrent(); $sys.elevated = ([Security.Principal.WindowsPrincipal]$id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) } catch {}',
  "try { $sys.smartAppControlRaw = [int](Microsoft.PowerShell.Management\\Get-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\CI\\Policy' -Name 'VerifiedAndReputablePolicyState').VerifiedAndReputablePolicyState } catch {}",
  "try { $cv = Microsoft.PowerShell.Management\\Get-ItemProperty -LiteralPath 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'; $sys.currentBuild = [string]$cv.CurrentBuild; $sys.ubr = [int]$cv.UBR; $sys.displayVersion = [string]$cv.DisplayVersion; $sys.editionId = [string]$cv.EditionID } catch {}",
  '$sec = $null',
  'if ($in.security) {',
  '  $sec = [ordered]@{ token = $null; volume = $null; paths = (New-Object System.Collections.ArrayList) }',
  '  try { $wi = [Security.Principal.WindowsIdentity]::GetCurrent(); $gs = New-Object System.Collections.ArrayList; foreach ($g in $wi.Groups) { [void]$gs.Add([string]$g.Value) }; $sec.token = [ordered]@{ userSid = [string]$wi.User.Value; groupSids = $gs.ToArray(); elevated = [bool](([Security.Principal.WindowsPrincipal]$wi).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) } } catch {}',
  '  if ($in.security.volumeRoot) { try { $d = New-Object System.IO.DriveInfo -ArgumentList ([string]$in.security.volumeRoot); $vo = [ordered]@{ driveType = [string]$d.DriveType; driveFormat = $null }; try { $vo.driveFormat = [string]$d.DriveFormat } catch {}; $sec.volume = $vo } catch {} }',
  '  $okDir = New-Object System.Collections.ArrayList',
  '  foreach ($n in @($in.security.nodes)) {',
  '    $r = [ordered]@{ attributes = $null; sddl = $null; descriptor = $null; error = $null }',
  '    $isDir = $false',
  '    $par = [int]$n.parent',
  "    if ($par -ge 0 -and -not $okDir[$par]) { $r.error = 'skipped-unverified-parent' }",
  '    else {',
  '      $it = $null',
  "      try { $it = Microsoft.PowerShell.Management\\Get-Item -LiteralPath ([string]$n.path) -Force } catch { if ($_.CategoryInfo.Category -eq 'ObjectNotFound') { $r.error = 'not-found' } else { $r.error = 'attributes-unavailable' } }",
  '      if ($null -ne $it) {',
  '        $a = [int]$it.Attributes',
  '        $r.attributes = $a',
  "        if (($a -band 1024) -ne 0) { $r.error = 'reparse-point' }",
  '        elseif (($a -band 16) -ne 0) {',
  '          $isDir = $true',
  `          if ($n.acl -eq $true) { ${ACL_READ} }`,
  '        }',
  `        elseif ($n.fileAcl -eq $true) { ${ACL_READ} }`,
  '      }',
  '    }',
  '    [void]$sec.paths.Add($r); [void]$okDir.Add($isDir)',
  '  }',
  '  $sec.paths = $sec.paths.ToArray()',
  '}',
  '$out = [ordered]@{ files = $files.ToArray(); system = $sys; security = $sec }',
  'Microsoft.PowerShell.Utility\\ConvertTo-Json -InputObject $out -Depth 10 -Compress',
].join('\n');

/** Environment names passed to the probe (values copied from the parent; none is a secret). */
export const PROBE_ENV_NAMES: readonly string[] = ['SystemRoot', 'windir', 'SystemDrive', 'TEMP', 'TMP', 'ProgramFiles', 'ProgramData', 'PROCESSOR_ARCHITECTURE'];

export interface WindowsProbeOptions {
  systemRoot: string;
  /** Parent environment; only PROBE_ENV_NAMES are copied. */
  parentEnv: Readonly<Record<string, string | undefined>>;
  runner?: ProcessRunner;
  timeoutMs?: number;
}

export function windowsPowerShellPathFor(systemRoot: string): string {
  return path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** Build the exact invocation (exported for tests). */
export function buildProbeInvocation(o: WindowsProbeOptions, files: readonly string[], security?: SecurityProbeRequest): { executable: string; args: string[]; env: Record<string, string> } {
  const env: Record<string, string> = {};
  const keys = Object.keys(o.parentEnv);
  for (const want of PROBE_ENV_NAMES) {
    const k = keys.find((x) => x.toUpperCase() === want.toUpperCase());
    const v = k === undefined ? undefined : o.parentEnv[k];
    if (v !== undefined && !isDenylistedName(want)) env[want] = v;
  }
  env[PROBE_INPUT_VARIABLE] = JSON.stringify(security === undefined ? { files } : { files, security: { nodes: security.nodes.map((n) => (n.fileAcl === true ? { path: n.path, parent: n.parent, acl: n.acl, fileAcl: true } : { path: n.path, parent: n.parent, acl: n.acl })), volumeRoot: security.volumeRoot } });
  const encoded = Buffer.from(PROBE_SCRIPT, 'utf16le').toString('base64');
  return {
    executable: windowsPowerShellPathFor(o.systemRoot),
    args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    env,
  };
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v.slice(0, 200) : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

const SID_STRING = /^S-1-\d{1,15}(?:-\d{1,10}){1,15}$/;
const SDDL_TEXT = /^[A-Za-z0-9:;()\-_]{1,16384}$/;
const MAX_GROUP_SIDS = 512;

function exactKeys(o: Record<string, unknown>, keys: readonly string[]): boolean {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => Object.prototype.hasOwnProperty.call(o, x));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const MAX_VIEW_ACES = 256;

/** Strict reading of the probe's numeric descriptor view (005B.3F.3H); null when anything is off. */
export function parseDescriptorView(v: unknown): DescriptorView | null {
  if (!isPlainObject(v) || !exactKeys(v, ['control', 'owner', 'group', 'aces'])) return null;
  const { control, owner, group } = v;
  if (typeof control !== 'number' || !Number.isInteger(control) || control < 0 || control > 0xffff) return null;
  // A-033-03: numeric SIDs of the view are structurally valid (32-bit values, canonical decimal); the token's own reading is unchanged.
  for (const s of [owner, group]) if (s !== null && !isValidNumericSid(s)) return null;
  let list: unknown = v.aces;
  if (isPlainObject(list)) list = [list]; // PowerShell 5.1 one-element unwrapping, as tolerated elsewhere
  let aces: DescriptorView['aces'] = null;
  if (list !== null) {
    if (!Array.isArray(list) || list.length > MAX_VIEW_ACES) return null;
    aces = [];
    for (const a of list) {
      if (!isPlainObject(a) || !exactKeys(a, ['type', 'flags', 'mask', 'sid'])) return null;
      const { type, flags, mask, sid } = a;
      if (typeof type !== 'number' || !Number.isInteger(type) || type < 0 || type > 0xff) return null;
      if (typeof flags !== 'number' || !Number.isInteger(flags) || flags < 0 || flags > 0xff) return null;
      // AccessMask is a signed 32-bit integer in .NET; either form is accepted and read as unsigned.
      if (mask !== null && (typeof mask !== 'number' || !Number.isInteger(mask) || mask < -0x80000000 || mask > 0xffffffff)) return null;
      if (sid !== null && !isValidNumericSid(sid)) return null;
      if ((mask === null) !== (sid === null)) return null;
      aces.push({ type, flags, mask: mask === null ? null : (mask as number) >>> 0, sid: sid as string | null });
    }
  }
  return { control, owner: owner as string | null, group: group as string | null, aces };
}

function parseSecurityPath(v: unknown, aclWanted: boolean, fileAclWanted = false): SecurityPathResult | null {
  if (!isPlainObject(v) || !exactKeys(v, ['attributes', 'sddl', 'descriptor', 'error'])) return null;
  const { attributes, sddl, error } = v;
  // 005B.3F.3H: the numeric view travels with the SDDL text, and only with it.
  if ((sddl === null) !== (v.descriptor === null)) return null;
  const view = v.descriptor === null ? null : parseDescriptorView(v.descriptor);
  if (v.descriptor !== null && view === null) return null;
  if (attributes !== null && (typeof attributes !== 'number' || !Number.isInteger(attributes) || attributes < 0 || attributes > 0xffffffff)) return null;
  if (sddl !== null && (typeof sddl !== 'string' || !SDDL_TEXT.test(sddl))) return null;
  if (error !== null && (typeof error !== 'string' || !(SECURITY_PATH_ERRORS as readonly string[]).includes(error))) return null;
  const reparse = typeof attributes === 'number' && (attributes & ATTRIBUTE_REPARSE_POINT) !== 0;
  const dir = typeof attributes === 'number' && (attributes & ATTRIBUTE_DIRECTORY) !== 0;
  // Consistency: an access list is read only for a plain directory; a skipped or absent node has nothing.
  if (reparse && (sddl !== null || error !== 'reparse-point')) return null;
  if (error === 'reparse-point' && !reparse) return null;
  if ((error === 'attributes-unavailable' || error === 'skipped-unverified-parent' || error === 'not-found') && (attributes !== null || sddl !== null)) return null;
  // 005B.3D: a plain file carries an access list exactly when fileAcl asked for it (contract J); otherwise none.
  const wanted = dir ? aclWanted : fileAclWanted;
  if (error === 'acl-unavailable' && (attributes === null || sddl !== null || !wanted)) return null;
  if (error === null && (attributes === null || (wanted ? sddl === null : sddl !== null))) return null;
  let text = sddl as string | null;
  if (text !== null && view !== null) {
    // A-033-01: relative aliases from the same descriptor's numeric SIDs, then the whole descriptor cross-checked.
    const r = resolveDescriptorSids(text, view);
    if (r.status === 'inconsistent') return null;
    text = r.sddl;
  }
  return { attributes: attributes as number | null, sddl: text, error: error as SecurityPathError | null };
}

/**
 * Strict parsing of the security section (005B.2B). Unknown or missing
 * fields, wrong types, a wrong number of entries or text the SDDL parser
 * would not accept make the affected part null; nothing malformed can
 * establish a successful validation.
 */
export function parseSecuritySection(raw: unknown, pathCount: number, aclWanted: readonly boolean[] = new Array<boolean>(pathCount).fill(true), fileAclWanted: readonly boolean[] = new Array<boolean>(pathCount).fill(false)): SecurityProbeResult | null {
  if (!isPlainObject(raw) || !exactKeys(raw, ['token', 'volume', 'paths'])) return null;
  const errors: string[] = [];
  let token: SecurityProbeResult['token'] = null;
  if (raw.token !== null) {
    const t = raw.token;
    let groups: unknown = isPlainObject(t) ? t.groupSids : undefined;
    if (typeof groups === 'string') groups = [groups]; // PowerShell 5.1 may unwrap a one-element array
    if (
      isPlainObject(t) &&
      exactKeys(t, ['userSid', 'groupSids', 'elevated']) &&
      typeof t.userSid === 'string' &&
      SID_STRING.test(t.userSid) &&
      typeof t.elevated === 'boolean' &&
      Array.isArray(groups) &&
      groups.length <= MAX_GROUP_SIDS &&
      groups.every((g) => typeof g === 'string' && SID_STRING.test(g))
    ) {
      token = { userSid: t.userSid, groupSids: [...(groups as string[])], elevated: t.elevated };
    } else errors.push('token malformed');
  }
  let volume: SecurityProbeResult['volume'] = null;
  if (raw.volume !== null) {
    const v = raw.volume;
    if (isPlainObject(v) && exactKeys(v, ['driveType', 'driveFormat']) && typeof v.driveType === 'string' && /^[A-Za-z]{1,20}$/.test(v.driveType) && (v.driveFormat === null || (typeof v.driveFormat === 'string' && /^[A-Za-z0-9]{1,20}$/.test(v.driveFormat)))) {
      volume = { driveType: v.driveType, driveFormat: v.driveFormat as string | null };
    } else errors.push('volume malformed');
  }
  let list: unknown = raw.paths;
  if (pathCount === 1 && isPlainObject(list)) list = [list]; // one-element unwrapping, as accepted for files
  let paths: (SecurityPathResult | null)[];
  if (list === null && pathCount === 0) paths = [];
  else if (!Array.isArray(list) || list.length !== pathCount) {
    errors.push('path results missing or of the wrong count');
    paths = new Array<null>(pathCount).fill(null);
  } else {
    paths = list.map((x, i) => parseSecurityPath(x, aclWanted[i] ?? true, fileAclWanted[i] ?? false));
    const bad = paths.filter((x) => x === null).length;
    if (bad > 0) errors.push(`${bad} path result(s) malformed`);
  }
  return { token, volume, paths, error: errors.length > 0 ? errors.join('; ') : null };
}

export function parseProbeOutput(stdout: string, fileCount: number, securityPathCount: number | null = null, aclWanted?: readonly boolean[], fileAclWanted?: readonly boolean[]): ProbeOutput {
  const sec = (v: SecurityProbeResult | null): Pick<ProbeOutput, 'security'> => (securityPathCount === null ? {} : { security: v });
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return { files: new Array<null>(fileCount).fill(null), system: null, ...sec(null), error: 'probe output was not valid JSON' };
  }
  const o = (parsed ?? {}) as Record<string, unknown>;
  let rawFiles = o.files;
  if (rawFiles !== undefined && rawFiles !== null && !Array.isArray(rawFiles)) rawFiles = [rawFiles];
  const list = Array.isArray(rawFiles) ? rawFiles : [];
  const files: (FileProbeResult | null)[] = [];
  for (let i = 0; i < fileCount; i++) {
    const f = list[i] as Record<string, unknown> | undefined;
    if (f === undefined || f === null || typeof f !== 'object') {
      files.push(null);
      continue;
    }
    files.push({
      signatureStatus: str(f.signatureStatus),
      signerSubject: str(f.signerSubject),
      timestamped: typeof f.timestamped === 'boolean' ? f.timestamped : null,
      fileVersion: str(f.fileVersion),
      productVersion: str(f.productVersion),
      companyName: str(f.companyName),
      productName: str(f.productName),
      originalFilename: str(f.originalFilename),
      error: str(f.error),
    });
  }
  const s = o.system as Record<string, unknown> | undefined;
  const system: SystemProbeResult | null =
    s === undefined || s === null || typeof s !== 'object'
      ? null
      : {
          elevated: typeof s.elevated === 'boolean' ? s.elevated : null,
          smartAppControlRaw: num(s.smartAppControlRaw),
          currentBuild: str(s.currentBuild),
          ubr: num(s.ubr),
          displayVersion: str(s.displayVersion),
          editionId: str(s.editionId),
        };
  return { files, system, ...sec(securityPathCount === null ? null : parseSecuritySection(o.security, securityPathCount, aclWanted, fileAclWanted)), error: null };
}

export function createWindowsProbe(o: WindowsProbeOptions): MetadataProbe {
  const runner = o.runner ?? defaultRunner;
  return {
    name: 'Windows PowerShell 5.1 (system path, -NoProfile): Get-AuthenticodeSignature, VersionInfo, registry',
    available: true,
    probe: async (files, security) => {
      // Strict input validation: an invalid security request is never sent; the run continues without it.
      const requestProblem = security === undefined ? null : validateSecurityRequest(security);
      const sendSecurity = security !== undefined && requestProblem === null ? security : undefined;
      const nothing = (error: string): ProbeOutput => ({ files: files.map(() => null), system: null, ...(security !== undefined ? { security: null } : {}), error });
      const inv = buildProbeInvocation(o, files, sendSecurity);
      const r = await runner(inv.executable, inv.args, inv.env, o.timeoutMs ?? 60_000);
      if (r.spawnError !== null) return nothing(`probe could not start: ${r.spawnError.slice(0, 120)}`);
      if (r.timedOut) return nothing('probe timed out');
      if (r.code !== 0) return nothing(`probe exited with code ${String(r.code)}`);
      if (r.stdout.length >= MAX_STDOUT) return nothing('probe output exceeded its bound');
      const out = parseProbeOutput(r.stdout, files.length, sendSecurity === undefined ? null : sendSecurity.nodes.length, sendSecurity?.nodes.map((n) => n.acl), sendSecurity?.nodes.map((n) => n.fileAcl === true));
      if (security !== undefined && sendSecurity === undefined) return { ...out, security: { token: null, volume: null, paths: security.nodes.map(() => null), error: `security request not sent: ${requestProblem}` } };
      return out;
    },
  };
}

/** Signer organization from a certificate subject: the CN value, quotes removed. */
export function publisherFromSubject(subject: string | null): string | null {
  if (subject === null) return null;
  const m = /(?:^|,\s*)CN=(?:"([^"]+)"|([^,]+))/.exec(subject);
  const v = (m?.[1] ?? m?.[2] ?? '').trim();
  return v.length > 0 ? v : null;
}
