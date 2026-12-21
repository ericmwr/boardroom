/**
 * The real, read-only Windows ports of the W10 recovery diagnostic
 * (Assignment 005B.3F.4D). Used only by run.ts after the gate; nothing
 * here runs on import, and no test calls it (the cloud tests inject
 * in-memory ports).
 *
 * Operations, all read-only:
 *   - lstat (bigint) and realpath of a path (Node);
 *   - one non-recursive readdir (Node), called only through the guarded
 *     listing of diagnostic.ts;
 *   - whole-file reads of the three evidence files (Node), bounded;
 *   - the reviewed read-only probe of the readiness diagnostic
 *     (src/readiness/metadata-probe.ts: one Windows PowerShell 5.1 process,
 *     Get-Item -Force attributes root to leaf, Get-Acl of requested folders,
 *     the token), parsed with the native suite's both-expectations reader
 *     (A-034-01);
 *   - the known-folder API through Windows PowerShell
 *     ([Environment]::GetFolderPath, read-only).
 * No operation creates, writes, removes, renames or changes anything, and no
 * process other than Windows PowerShell 5.1 from the system folder is
 * started (never a provider, never a helper).
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildProbeTree, type ProbeNode, type ProbeTarget } from '../../src/readiness/fs-guard.ts';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT, buildProbeInvocation, defaultRunner, type SecurityProbeResult, windowsPowerShellPathFor } from '../../src/readiness/metadata-probe.ts';
import type { AttributeFact, SecurityFact, StatFact } from '../../test/native-s3/support/boundary.ts';
import { parseNativeProbeSection } from '../../test/native-s3/support/probe-entry.ts';
import type { RecoveryPorts } from './ports.ts';

const PROBE_TIMEOUT_MS = 120_000;

function systemRoot(): string {
  return process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows';
}

/** One run of the reviewed read-only probe over a tree of nodes; null when it did not answer. */
async function probe(nodes: ProbeNode[], volumeRoot: string | null): Promise<SecurityProbeResult | null> {
  if (nodes.length === 0) return { token: null, volume: null, paths: [], error: null };
  const inv = buildProbeInvocation({ systemRoot: systemRoot(), parentEnv: process.env }, [], { nodes, volumeRoot });
  const r = await defaultRunner(inv.executable, inv.args, inv.env, PROBE_TIMEOUT_MS);
  if (r.code !== 0 || r.spawnError !== null) return null;
  return parseNativeProbeSection(r.stdout, nodes);
}

async function probePaths(paths: readonly string[], acl: boolean): Promise<{ sec: SecurityProbeResult | null; at: (p: string) => SecurityProbeResult['paths'][number] | null }> {
  const targets: ProbeTarget[] = paths.map((p) => ({ path: p, api: path.win32, caseInsensitive: true, acl: acl ? 'leaf' : 'none' }));
  const nodes = buildProbeTree(targets);
  const sec = await probe(nodes, paths.length > 0 ? `${paths[0]!.slice(0, 2)}\\` : null);
  return {
    sec,
    at: (p) => {
      const i = nodes.findIndex((n) => n.path.toLowerCase() === p.toLowerCase());
      return sec === null || i === -1 ? null : (sec.paths[i] ?? null);
    },
  };
}

async function powershellLine(script: string): Promise<string | null> {
  const r = await defaultRunner(windowsPowerShellPathFor(systemRoot()), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { SystemRoot: systemRoot() }, 60_000);
  const v = r.stdout.replace(/\r?\n$/, '');
  return r.code === 0 && v.length > 3 && !v.includes('\n') ? v : null;
}

export function windowsRecoveryPorts(repoRoot: string): RecoveryPorts {
  return {
    platform: 'win32',
    env: (n) => {
      const k = Object.keys(process.env).find((x) => x.toUpperCase() === n.toUpperCase());
      return k === undefined ? undefined : process.env[k];
    },
    knownLocal: () => powershellLine("[Environment]::GetFolderPath('LocalApplicationData')"),
    lstat: (p): StatFact => {
      const st = fs.lstatSync(p, { bigint: true });
      return { kind: st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other', identity: { dev: st.dev, ino: st.ino, birth: st.birthtimeNs } };
    },
    realpath: (p) => fs.realpathSync.native(p),
    attributes: async (paths) => {
      const { at } = await probePaths(paths, false);
      return paths.map((p): AttributeFact | null => {
        const r = at(p);
        return r === null || r.attributes === null ? null : { directory: (r.attributes & ATTRIBUTE_DIRECTORY) !== 0, reparsePoint: (r.attributes & ATTRIBUTE_REPARSE_POINT) !== 0 };
      });
    },
    security: async (paths) => {
      const { sec, at } = await probePaths(paths, true);
      return paths.map((p): SecurityFact | null => {
        const r = at(p);
        return r === null || sec === null ? null : { sddl: r.sddl, token: sec.token };
      });
    },
    // The token, read while the probe looks at this diagnostic's own workspace folder (attributes only).
    token: async () => (await probe(buildProbeTree([{ path: repoRoot, api: path.win32, caseInsensitive: true, acl: 'none' }]), `${repoRoot.slice(0, 2)}\\`))?.token ?? null,
    readdir: (p) => fs.readdirSync(p),
    readFile: (p, max) => {
      const st = fs.lstatSync(p, { bigint: true });
      if (st.size > BigInt(max)) throw Object.assign(new Error('larger than allowed'), { code: 'EFBIG' });
      const text = fs.readFileSync(p, 'utf8');
      if (Buffer.byteLength(text, 'utf8') > max) throw Object.assign(new Error('larger than allowed'), { code: 'EFBIG' });
      return text;
    },
  };
}
