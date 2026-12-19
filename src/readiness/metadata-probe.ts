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

export interface ProbeOutput {
  files: (FileProbeResult | null)[];
  system: SystemProbeResult | null;
  error: string | null;
}

export interface MetadataProbe {
  readonly name: string;
  readonly available: boolean;
  probe(files: readonly string[]): Promise<ProbeOutput>;
}

/** Used where no metadata method exists (non-Windows). Reports everything as unavailable. */
export const NULL_PROBE: MetadataProbe = {
  name: 'none (not Windows)',
  available: false,
  probe: async (files) => ({ files: files.map(() => null), system: null, error: 'metadata probe not available on this platform' }),
};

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
  '$out = [ordered]@{ files = $files.ToArray(); system = $sys }',
  'Microsoft.PowerShell.Utility\\ConvertTo-Json -InputObject $out -Depth 4 -Compress',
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
export function buildProbeInvocation(o: WindowsProbeOptions, files: readonly string[]): { executable: string; args: string[]; env: Record<string, string> } {
  const env: Record<string, string> = {};
  const keys = Object.keys(o.parentEnv);
  for (const want of PROBE_ENV_NAMES) {
    const k = keys.find((x) => x.toUpperCase() === want.toUpperCase());
    const v = k === undefined ? undefined : o.parentEnv[k];
    if (v !== undefined && !isDenylistedName(want)) env[want] = v;
  }
  env[PROBE_INPUT_VARIABLE] = JSON.stringify({ files });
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

export function parseProbeOutput(stdout: string, fileCount: number): ProbeOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return { files: new Array<null>(fileCount).fill(null), system: null, error: 'probe output was not valid JSON' };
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
  return { files, system, error: null };
}

export function createWindowsProbe(o: WindowsProbeOptions): MetadataProbe {
  const runner = o.runner ?? defaultRunner;
  return {
    name: 'Windows PowerShell 5.1 (system path, -NoProfile): Get-AuthenticodeSignature, VersionInfo, registry',
    available: true,
    probe: async (files) => {
      const inv = buildProbeInvocation(o, files);
      const r = await runner(inv.executable, inv.args, inv.env, o.timeoutMs ?? 60_000);
      if (r.spawnError !== null) return { files: files.map(() => null), system: null, error: `probe could not start: ${r.spawnError.slice(0, 120)}` };
      if (r.timedOut) return { files: files.map(() => null), system: null, error: 'probe timed out' };
      if (r.code !== 0) return { files: files.map(() => null), system: null, error: `probe exited with code ${String(r.code)}` };
      return parseProbeOutput(r.stdout, files.length);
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
