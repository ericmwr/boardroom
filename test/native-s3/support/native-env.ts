/**
 * Windows side of the S3 native suite (Assignment 005B.3E, S3.4): the real
 * ports behind the fixture boundary, the read-only probe, direct helper
 * sessions, the test-only process query, and the fixture world for the
 * integrated C0 to C6 routine.
 *
 * Nothing here runs on import. Every function that starts a process or
 * touches the file system is only called by case bodies after the gate
 * (gate.ts) issued an authorization for the stage. Stages B to E refuse on
 * any platform other than Windows; nothing in this module is exercised in
 * the cloud except through the injected-port logic it shares with
 * boundary.ts and cleanup.ts.
 *
 * Process rules (task section 6): every process started here is started by
 * this run without a shell, and the only processes it ever ends are its own
 * children, through the ChildProcess object or the helper session that
 * started them (positive identification by handle, never by a process ID
 * lookup, a name or a command line). The process query (S3-W30) only reads
 * the start time of process IDs this run itself started.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnvView } from '../../../src/readiness/env-access.ts';
import { buildProbeTree, type ProbeNode, type ProbeTarget } from '../../../src/readiness/fs-guard.ts';
import { evaluateJournalEvidence, planJournal, probeContractJ } from '../../../src/readiness/journal-evidence.ts';
import { buildProbeInvocation, createWindowsProbe, defaultRunner, type MetadataProbe, type ProcessRunner, type SecurityProbeResult, windowsPowerShellPathFor } from '../../../src/readiness/metadata-probe.ts';
import { NATIVE_WORK_ROOT_IO, prepareWorkRoot } from '../../../src/readiness/work-root.ts';
import { ancestorIdentityFromStats } from '../../../src/workroot/file-identity.ts';
import { authorizationFrame, awaitExit, HELPER_PROTOCOL, type HelperLauncher, type HelperResult, parseReady, parseResult, READY_TIMEOUT_MS, RESULT_TIMEOUT_MS, STREAM_COMPLETION_MS, type HelperReady } from '../../../src/workroot/helper-protocol.ts';
import { createProductionHelperLauncher, createTestVariantHelperLauncher, type TestVariantOptions } from '../../../src/workroot/helper-native.ts';
import { buildWorkRootPorts, NODE_WORK_ROOT_WRITE_IO, type WorkRootWriteIo } from '../../../src/workroot/integration.ts';
import { FileJournalStore, type JournalFsOps, NODE_JOURNAL_FS } from '../../../src/workroot/journal-file.ts';
import { journalLocationAt, type JournalLocation } from '../../../src/workroot/journal-location.ts';
import { type AncestorIdentity, sha256Hex } from '../../../src/workroot/journal-schema.ts';
import type { OracleAnswer, ProcessOracle } from '../../../src/workroot/replay.ts';
import { NamedPipeWriterLock } from '../../../src/workroot/writer-lock.ts';
import type { WorkRootPorts } from '../../../src/workroot/creation.ts';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT } from '../../../src/readiness/metadata-probe.ts';
import { workRootPathDigest } from '../../../src/readiness/work-root.ts';
import { type FileIdentity, identityEquals, type JournalRecord, parseLine } from '../../../src/workroot/journal-schema.ts';
import { type AttributeFact, type BoundaryPorts, componentsOf, type CreationEvidence, type FixtureBase, type Identity, identityFromFileIdentity, parseIdentityText, type SecurityFact, type StatFact } from './boundary.ts';
import type { LinkFact, RemovePorts } from './cleanup.ts';
import { nativeCreationProblem } from './cleanability.ts';
import { NATIVE_DESCRIPTORS } from './descriptors.ts';
import { ancestorIdentitiesOf, type ContainerCleanup, type ContainerPorts, type ContainerRemovePorts, type InventoryPorts, listOwnContainer, type PrivateCreation, type RunContainer } from './container.ts';
import { guardDescriptor } from './descriptor-guard.ts';
import { fixtureWorkRootIo } from './fixture-io.ts';
import { exclusiveCreate, identityOfStats, writeAll } from './exclusive-file.ts';
import { parseNativeProbeSection } from './probe-entry.ts';
import { childProcessTracked, currentLedger, helperSessionTracked, oracleTracked, trackedLauncher, type TrackedProcess } from './processes.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..');

// ---------------------------------------------------------------- the probe (read-only)

const systemRoot = (): string => process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows';

/**
 * One run of the read-only probe script on a tree of nodes (never through
 * createWindowsProbe's production request validation: fixture-rooted trees).
 * A-034-01 (005B.3F.4A): the output is read with both expectation arrays of
 * the request (directory `acl` and file `fileAcl`), exactly as the
 * production probe reads it; before, the file expectations were dropped and
 * a requested file access list was refused as unexpected. `runner` is
 * injectable for the cloud regressions only (s39); the native cases use the
 * default.
 */
export async function runProbe(nodes: ProbeNode[], volumeRoot: string | null, runner: ProcessRunner = defaultRunner): Promise<SecurityProbeResult | null> {
  if (nodes.length === 0) return { token: null, volume: null, paths: [], error: null };
  const inv = buildProbeInvocation({ systemRoot: systemRoot(), parentEnv: process.env }, [], { nodes, volumeRoot });
  const r = await runner(inv.executable, inv.args, inv.env, 120_000);
  if (r.code !== 0 || r.spawnError !== null) return null;
  return parseNativeProbeSection(r.stdout, nodes);
}

/** Facts of a set of paths from one probe run (attributes for all; access list where `acl`). */
async function probePaths(paths: readonly string[], acl: boolean): Promise<{ sec: SecurityProbeResult | null; at: (p: string) => { attributes: number | null; sddl: string | null; error: string | null } | null }> {
  const targets: ProbeTarget[] = paths.map((p) => ({ path: p, api: path.win32, caseInsensitive: true, acl: acl ? 'leaf' : 'none' }));
  const nodes = buildProbeTree(targets);
  const sec = await runProbe(nodes, paths.length > 0 ? `${paths[0]!.slice(0, 2)}\\` : null);
  return {
    sec,
    at: (p) => {
      const i = nodes.findIndex((n) => n.path.toLowerCase() === p.toLowerCase());
      return sec === null || i === -1 ? null : (sec.paths[i] ?? null);
    },
  };
}

function statFact(st: fs.BigIntStats): StatFact {
  return { kind: st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other', identity: { dev: st.dev, ino: st.ino, birth: st.birthtimeNs } };
}

export function randomSuffix(): string {
  return randomBytes(18).toString('base64url'); // 24 characters of [A-Za-z0-9_-]
}

/** The real Windows ports of the fixture boundary. */
export function windowsBoundaryPorts(): BoundaryPorts {
  return {
    platform: 'win32',
    tmpdir: () => os.tmpdir(),
    env: (n) => {
      const k = Object.keys(process.env).find((x) => x.toUpperCase() === n.toUpperCase());
      return k === undefined ? undefined : process.env[k];
    },
    realpath: (p) => fs.realpathSync.native(p),
    lstat: (p) => statFact(fs.lstatSync(p, { bigint: true })),
    attributes: async (paths) => {
      const { at } = await probePaths(paths, false);
      return paths.map((p): AttributeFact | null => {
        const r = at(p);
        if (r === null || r.attributes === null) return null;
        return { directory: (r.attributes & ATTRIBUTE_DIRECTORY) !== 0, reparsePoint: (r.attributes & ATTRIBUTE_REPARSE_POINT) !== 0 };
      });
    },
    security: async (paths) => {
      const { sec, at } = await probePaths(paths, true);
      return paths.map((p): SecurityFact | null => {
        const r = at(p);
        return r === null || sec === null ? null : { sddl: r.sddl, token: sec.token };
      });
    },
    mkdir: (p) => fs.mkdirSync(p),
    randomSuffix,
  };
}

/**
 * A-025-04: the link facts of registered junctions, read-only. The reparse
 * type comes from Windows PowerShell's Get-Item LinkType (Junction,
 * SymbolicLink, or another tag), the target from Node's readlink (the
 * reparse data itself; the junction is never entered). Anything that
 * cannot be read is null (the junction is then left in place).
 */
async function windowsLinkFacts(paths: readonly string[]): Promise<(LinkFact | null)[]> {
  if (paths.length === 0) return [];
  const list = paths.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
  const script = `foreach ($p in @(${list})) { try { $i = Get-Item -LiteralPath $p -Force -ErrorAction Stop; $t = [string]$i.LinkType; if ($t -eq '') { 'none' } else { $t } } catch { 'error' } }`;
  const r = await defaultRunner(windowsPowerShellPathFor(systemRoot()), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { SystemRoot: systemRoot() }, 60_000);
  const types = r.code === 0 ? r.stdout.split(/\r?\n/).filter((l) => l !== '') : [];
  return paths.map((p, i): LinkFact | null => {
    const t = types.length === paths.length ? types[i]! : 'error';
    if (t === 'error') return null;
    let target: string | null = null;
    try {
      target = normalizeLinkTarget(fs.readlinkSync(p));
    } catch {
      target = null;
    }
    return { type: t === 'Junction' ? 'junction' : t === 'SymbolicLink' ? 'symbolic-link' : t === 'none' ? 'none' : 'other', target };
  });
}

/** Strips the \\?\ and \\??\ prefixes and a trailing separator (junction targets as readlink reports them). */
export function normalizeLinkTarget(t: string): string {
  let s = t.replace(/^\\\\\?\\|^\\\?\?\\/, '');
  if (s.length > 3 && s.endsWith('\\')) s = s.slice(0, -1);
  return s;
}

export function windowsRemovePorts(b: BoundaryPorts = windowsBoundaryPorts()): RemovePorts {
  return { lstat: b.lstat, attributes: b.attributes, linkFacts: windowsLinkFacts, rmdir: (p) => fs.rmdirSync(p), unlink: (p) => fs.unlinkSync(p) };
}

/** The token of the current process as the probe reports it (user SID kept in memory only). */
export async function currentToken(): Promise<SecurityProbeResult['token']> {
  // 005B.3F.2: the probe reads the token while looking at the repository folder (read-only; never %TEMP%).
  const t = REPO_ROOT;
  const sec = await runProbe(buildProbeTree([{ path: t, api: path.win32, caseInsensitive: true, acl: 'none' }]), `${t.slice(0, 2)}\\`);
  return sec?.token ?? null;
}

/** Windows PowerShell's version (read-only, one process). */
export async function powershellVersion(): Promise<string | null> {
  const script = '$PSVersionTable.PSVersion.ToString()';
  const r = await defaultRunner(windowsPowerShellPathFor(systemRoot()), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { SystemRoot: systemRoot() }, 60_000);
  const v = r.stdout.trim();
  return r.code === 0 && /^[0-9.]{3,20}$/.test(v) ? v : null;
}

// ---------------------------------------------------------------- test-only process query (S3-W30)

/** Process IDs this run started (the query refuses any other). */
const OWN_PIDS = new Set<number>();
export function rememberOwnPid(pid: number | null | undefined): void {
  if (typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0) OWN_PIDS.add(pid);
}

/**
 * Test-only process-existence query (there is no production oracle yet:
 * finding F-3E-2). Reads the start time (FILETIME) of a process this run
 * started, or reports that no process has that ID. Read-only; never ends
 * a process.
 */
export const TEST_PROCESS_ORACLE: ProcessOracle = {
  query: async (pid: number): Promise<OracleAnswer> => {
    if (!OWN_PIDS.has(pid)) return { kind: 'error', code: 'not-a-process-of-this-run' };
    const script = `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($null -eq $p) { 'none' } else { try { [string]$p.StartTime.ToFileTimeUtc() } catch { 'error' } }`;
    const r = await defaultRunner(windowsPowerShellPathFor(systemRoot()), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { SystemRoot: systemRoot() }, 60_000);
    const out = r.stdout.trim();
    if (r.code !== 0) return { kind: 'error', code: `query-exit-${String(r.code)}` };
    if (out === 'none') return { kind: 'no-process' };
    if (/^[1-9][0-9]{0,19}$/.test(out)) return { kind: 'process', creationTime: out };
    return { kind: 'error', code: 'query-unreadable' };
  },
};

// ---------------------------------------------------------------- helper sessions without the routine

/** Identities of every component from the drive root down to `parent` (Node lstat, as C0 records them). */
export function chainIdentities(parent: string): AncestorIdentity[] {
  return componentsOf(parent, 'win32').map((c) => ancestorIdentityFromStats(fs.lstatSync(c, { bigint: true })));
}

export interface DirectRun {
  started: boolean;
  /** A start refused by the operating system (application control, antivirus): recorded, the case stops (N10). */
  blocked: string | null;
  ready: HelperReady | null;
  result: HelperResult | null;
  /** Raw protocol trouble: no line, malformed, timeout, violation. */
  violation: string | null;
  exitCode: number | null;
  completion: string;
  pid: number | null;
  /**
   * 005B.3F.4A (W30 observation): only when input was closed without go.
   * The helper's documented answer (PROTOCOL.md H5 and section 8: a
   * `not-authorized` line, exit 3) is read and classified here, so it is no
   * longer left unread and reported by the stream check as
   * `unexpected-output`. Values: a not-authorized reason, `unrecognized
   * line`, or `no line (<kind>)`. Null when go was sent.
   */
  notAuthorized: string | null;
  /** 008D: the helper reported that every ancestor is pinned (test variant, `signal-after-pin` only). */
  pinned: boolean;
}

/** Strict reading of the test variant's `pinned` line (PROTOCOL.md section 5a, 008D). */
export function isPinnedLine(text: string): boolean {
  return text === `{"protocol":${HELPER_PROTOCOL},"phase":"pinned"}`;
}

export const NOT_AUTHORIZED_REASONS = ['eof', 'incomplete', 'malformed', 'input-error', 'stdin-not-pipe'] as const;

/** Strict reading of the helper's not-authorized line (PROTOCOL.md section 6); null for anything else. */
export function parseNotAuthorizedLine(text: string): (typeof NOT_AUTHORIZED_REASONS)[number] | null {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null;
  const r = o as Record<string, unknown>;
  const keys = Object.keys(r);
  if (keys.length !== 3 || !['protocol', 'phase', 'reason'].every((k) => keys.includes(k))) return null;
  if (r.protocol !== HELPER_PROTOCOL || r.phase !== 'not-authorized') return null;
  return typeof r.reason === 'string' && (NOT_AUTHORIZED_REASONS as readonly string[]).includes(r.reason) ? (r.reason as (typeof NOT_AUTHORIZED_REASONS)[number]) : null;
}

/**
 * One helper start with the go-handshake, outside the journal routine
 * (rows that test the helper itself). `go: false` closes input without
 * authorizing (S3-W30); `beforeGo` runs while the helper waits; `onPinned`
 * runs only after the helper's own `pinned` line (008D, S3-W16), never
 * after an elapsed time.
 */
export async function runHelperDirect(launcher: HelperLauncher, ancestors: AncestorIdentity[] | null, o: { go?: boolean; beforeGo?: (pid: number, ready: HelperReady) => Promise<void>; onPinned?: () => void } = {}): Promise<DirectRun> {
  const out: DirectRun = { started: false, blocked: null, ready: null, result: null, violation: null, exitCode: null, completion: 'not-run', pid: null, notAuthorized: null, pinned: false };
  const s = await launcher.spawn();
  out.pid = s.spawnedPid;
  rememberOwnPid(s.spawnedPid);
  currentLedger().track(helperSessionTracked('helper (direct run)', s)); // A-025-06: registered at its start
  if (s.spawnedPid === null) {
    out.blocked = 'the helper process could not be started (blocked by application control or antivirus, or missing)';
    return out;
  }
  out.started = true;
  const first = await s.readLine(READY_TIMEOUT_MS);
  if (first.kind !== 'line') {
    out.violation = `no ready line (${first.kind})`;
    await s.closeInput();
    out.exitCode = await awaitExit(s);
    return out;
  }
  out.ready = parseReady(first.text);
  if (out.ready === null) {
    out.violation = 'malformed ready line';
    await s.closeInput();
    out.exitCode = await awaitExit(s);
    return out;
  }
  if (o.beforeGo !== undefined) await o.beforeGo(out.ready.pid, out.ready);
  if (o.go === false || ancestors === null) {
    await s.closeInput();
    // 005B.3F.4A: read the documented not-authorized answer instead of leaving it unread.
    const na = await s.readLine(RESULT_TIMEOUT_MS);
    out.notAuthorized = na.kind === 'line' ? (parseNotAuthorizedLine(na.text) ?? 'unrecognized line') : `no line (${na.kind})`;
  } else {
    const frame = authorizationFrame(ancestors);
    if (frame === null) throw new Error('the ancestor chain cannot be stated as an authorization frame');
    const sent = await s.sendGo(frame);
    if (sent.kind !== 'sent') out.violation = `go not sent (${sent.detail})`;
    let line = await s.readLine(RESULT_TIMEOUT_MS);
    if (o.onPinned !== undefined && line.kind === 'line' && isPinnedLine(line.text)) {
      out.pinned = true;
      o.onPinned();
      line = await s.readLine(RESULT_TIMEOUT_MS);
    }
    if (line.kind === 'line') {
      out.result = parseResult(line.text);
      if (out.result === null) out.violation = 'malformed result line';
    } else out.violation = `no result line (${line.kind}${line.kind === 'violation' ? `: ${line.detail}` : ''})`;
  }
  out.exitCode = await awaitExit(s);
  const c = await s.completion(STREAM_COMPLETION_MS);
  out.completion = c.kind === 'clean' ? 'clean' : `${c.kind}: ${c.detail}`;
  return out;
}

export function productionLauncher(target: string): HelperLauncher {
  const l = createProductionHelperLauncher(target, process.env);
  if (!l.ok) throw new Error(`production helper not usable: ${l.reason}`);
  return l.launcher;
}

export function testVariantLauncher(target: string, descriptor: TestVariantOptions['descriptor'], fault: TestVariantOptions['fault']): HelperLauncher {
  // A-025-03: the null-DACL variant is excluded from native execution; there is no option that enables it.
  // 008A (4C-1, 4C-2): the empty DACL and no-user-entry are retired from native creation as well; the message names which rule applies.
  if (!(NATIVE_DESCRIPTORS as readonly string[]).includes(descriptor)) throw new Error(nativeCreationProblem(descriptor) ?? `the ${descriptor} variant is not a native descriptor; it stays simulation-only`);
  // 005B.3F.2: the active stage's descriptor policy (stage C: private only), before any process starts.
  guardDescriptor(descriptor);
  // Design R: the fixture root is this process's LOCALAPPDATA; the helper natively requires it to equal the known folder.
  const l = createTestVariantHelperLauncher(target, { descriptor, fault }, process.env);
  if (!l.ok) throw new Error(`test-variant helper not usable: ${l.reason}`);
  return l.launcher;
}

// ---------------------------------------------------------------- design R: the run container and case bases (005B.3F.2)

/**
 * The Local folder from the known-folder API (Windows PowerShell's
 * [Environment]::GetFolderPath('LocalApplicationData'), which asks the
 * shell's known-folder store, not the LOCALAPPDATA variable). Read-only;
 * null when it cannot be read.
 */
export async function knownLocalFolder(): Promise<string | null> {
  const script = "[Environment]::GetFolderPath('LocalApplicationData')";
  const r = await defaultRunner(windowsPowerShellPathFor(systemRoot()), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { SystemRoot: systemRoot() }, 60_000);
  const v = r.stdout.replace(/\r?\n$/, '');
  return r.code === 0 && v.length > 3 && !v.includes('\n') ? v : null;
}

/** Ancestor identities (volume serial, file ID) of a chain of Node identities, root first. */
export function ancestorIdentities(chain: readonly Identity[]): AncestorIdentity[] {
  return ancestorIdentitiesOf(chain);
}

/**
 * The real Windows ports of design R: the boundary ports, the known-folder
 * source, and private creation by the pinned test-variant helper (the
 * descriptor is fixed to 'private'; the active stage's policy and the
 * helper's native rule are checked again on every start). The raw exchange
 * is returned; container.ts judges it (validatePrivateCreation, A-027-03).
 */
export function windowsContainerPorts(): ContainerPorts {
  return {
    ...windowsBoundaryPorts(),
    knownLocal: knownLocalFolder,
    createPrivate: async (target, chain): Promise<PrivateCreation> => {
      const run = await runHelperDirect(testVariantLauncher(target, 'private', 'none'), [...chain]);
      return { started: run.started, blocked: run.blocked, pid: run.pid, ready: run.ready, result: run.result, violation: run.violation, exitCode: run.exitCode, completion: run.completion };
    },
  };
}

/** Removal ports of the run container (one non-recursive rmdir; never a listing). */
export function windowsContainerRemovePorts(): ContainerRemovePorts {
  const b = windowsBoundaryPorts();
  return { lstat: b.lstat, attributes: b.attributes, rmdir: (p) => fs.rmdirSync(p) };
}

/** Read-only ports of the guarded fixture inventory (A-027-02): one probe run, lstat, realpath, then one listing per folder. */
export function windowsInventoryPorts(): InventoryPorts {
  const b = windowsBoundaryPorts();
  return { platform: b.platform, env: b.env, tmpdir: b.tmpdir, realpath: b.realpath, lstat: b.lstat, attributes: b.attributes, knownLocal: knownLocalFolder, readdir: (p) => fs.readdirSync(p) };
}

/** The names inside this run's own container (case-base reconciliation; guarded, A-027-02). */
export function ownContainerListing(c: RunContainer, cleanup: ContainerCleanup | null): ReturnType<typeof listOwnContainer> {
  const b = windowsBoundaryPorts();
  return listOwnContainer(c, { lstat: b.lstat, attributes: b.attributes, readdir: (p) => fs.readdirSync(p) }, cleanup);
}

// ---------------------------------------------------------------- fixture world for the integrated routine

/**
 * Fixed layout inside one base (task section 3; implementation record
 * section 5.4):
 *
 *   <base>\u\prof                 the fixture "profile" (separation anchor)
 *   <base>\u\prof\lad             the fixture %LOCALAPPDATA%
 *   <base>\u\prof\lad\Boardroom\state\work-root.jsonl   the fixture journal
 *   <base>\wr                     the fixture work root (a direct child: the helper's native boundary)
 *
 * The S2 separation rules are evaluated against this fixture environment,
 * not against Eric's real profile: the fixture work root is inside the real
 * profile on purpose (privacy of weak fixtures), which the real rules
 * would refuse. 008F (F-008F-1): for the same reason the instruction-name
 * rule (V8) does not look at the folders above the run container
 * (fixture-io.ts). Native rows therefore prove helper, NTFS, journal and
 * lock behaviour, never the separation or the isolation of a real location
 * (RW rows, S4).
 */
export const LAYOUT = { users: 'u', profile: 'u\\prof', lad: 'u\\prof\\lad', workRoot: 'wr' } as const;

export interface FixtureWorld {
  base: FixtureBase;
  workRoot: string;
  env: Record<string, string>;
  location: JournalLocation;
  /** A random 64-hex value naming this world's writer pipe (never the real user's pipe). */
  lockDigest: string;
  userSidDigest: string;
}

export async function prepareWorld(base: FixtureBase): Promise<FixtureWorld> {
  for (const rel of [LAYOUT.users, LAYOUT.profile, LAYOUT.lad]) {
    const r = base.mkdir(rel);
    if (!r.ok) throw new Error(`fixture layout: ${r.reason}`);
  }
  const token = await currentToken();
  if (token === null) throw new Error('the probe did not report the current token');
  const profile = base.abs(LAYOUT.profile);
  const lad = base.abs(LAYOUT.lad);
  const l = journalLocationAt(lad, profile, 'win32');
  if (!l.ok) throw new Error(`fixture journal location refused: ${l.reason}`);
  const location = l.location;
  // A-025-06: helpers a writer of this world recorded (also those a test-owned child started) are settled before cleanup.
  currentLedger().discover(() => journalHelperProcesses({ location }));
  return { base, workRoot: base.abs(LAYOUT.workRoot), env: { USERPROFILE: profile, LOCALAPPDATA: lad, SystemRoot: systemRoot() }, location: l.location, lockDigest: randomBytes(32).toString('hex'), userSidDigest: sha256Hex(token.userSid) };
}

/**
 * Write io that checks the boundary before each C5/C6 write and registers
 * the result. A-025-02: the marker is created here exactly as
 * NODE_WORK_ROOT_WRITE_IO creates it (exclusive open, whole write, flush,
 * the descriptor's own fstat), except that the creating descriptor's
 * identity is registered as creation evidence before anything is written;
 * `content` replaces the write-and-flush step only (S3-W12 during-marker).
 */
export function guardedWriteIo(base: FixtureBase, o: { mkdirExclusive?: (p: string) => void; content?: (fd: number, bytes: Uint8Array) => void } = {}): WorkRootWriteIo {
  const rel = (p: string): string => path.win32.relative(base.path, p);
  const mkdirExclusive = o.mkdirExclusive ?? NODE_WORK_ROOT_WRITE_IO.mkdirExclusive;
  const content =
    o.content ??
    ((fd: number, bytes: Uint8Array) => {
      writeAll(fd, bytes);
      fs.fsyncSync(fd);
    });
  return {
    mkdirExclusive: (p) => {
      const r = base.mkdir(rel(p), { mkdir: (x) => mkdirExclusive(x) });
      if (!r.ok) throw Object.assign(new Error(r.reason), { code: r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
    },
    createExclusiveFile: (p, bytes) => {
      const holder: { stats: fs.BigIntStats | null } = { stats: null };
      const r = base.createFile(rel(p), (abs, created) => {
        holder.stats = exclusiveCreate(abs, created, (fd) => content(fd, bytes));
      });
      if (!r.ok || holder.stats === null) throw Object.assign(new Error(r.ok ? 'no stats' : r.reason), { code: !r.ok && r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
      return holder.stats;
    },
  };
}

/** Journal file operations that check the boundary before each folder or file creation and register it. */
export function guardedJournalFs(base: FixtureBase, inner: JournalFsOps = NODE_JOURNAL_FS): JournalFsOps {
  const rel = (p: string): string => path.win32.relative(base.path, p);
  return {
    ...inner,
    mkdir: (p) => {
      const r = base.mkdir(rel(p), { mkdir: (x) => inner.mkdir(x) });
      if (!r.ok) throw Object.assign(new Error(r.reason), { code: r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
    },
    open: (p, flags, mode) => {
      if ((flags & fs.constants.O_CREAT) === 0) return inner.open(p, flags, mode);
      // A-025-02: a fixture file is only ever created exclusively; the creating descriptor's identity is the evidence.
      if ((flags & fs.constants.O_EXCL) === 0) throw Object.assign(new Error('a fixture file is created only exclusively (O_EXCL)'), { code: 'EBOUNDARY' });
      const holder = { fd: -1 };
      const r = base.createFile(rel(p), (abs, created) => {
        holder.fd = inner.open(abs, flags, mode);
        created(identityOfStats(inner.fstat(holder.fd)));
      });
      if (!r.ok) {
        if (holder.fd !== -1) inner.close(holder.fd);
        throw Object.assign(new Error(r.reason), { code: r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
      }
      return holder.fd;
    },
  };
}

/** 008F: the validator's read access for this world (V8 not evaluated above the run container; everything else real). */
function worldIo(w: FixtureWorld): ReturnType<typeof fixtureWorkRootIo> {
  return fixtureWorkRootIo(NATIVE_WORK_ROOT_IO, w.base.temp.chain.map((c) => c.path));
}

/** The S3.3 ports for a fixture world (real probe, real helper, real named pipe under a fixture-only name, real file journal). */
export function worldPorts(w: FixtureWorld, helper: HelperLauncher, helperC0: Parameters<typeof buildWorkRootPorts>[0]['helperC0'], o: { checkpoint?: WorkRootPorts['checkpoint']; journalFs?: JournalFsOps; write?: WorkRootWriteIo } = {}): WorkRootPorts {
  // A-025-06: the routine's helper is registered with the run's process ledger at its start.
  helper = trackedLauncher(helper, `helper (${path.win32.basename(w.workRoot)})`);
  const probe: MetadataProbe = createWindowsProbe({ systemRoot: systemRoot(), parentEnv: process.env });
  const store = new FileJournalStore({ location: w.location, chainVerdict: () => probeContractJ(probe, w.location), mayCreateFolders: true, fsOps: o.journalFs ?? guardedJournalFs(w.base) });
  const ports = buildWorkRootPorts({
    workRoot: w.workRoot,
    env: createEnvView(w.env, 'win32'),
    profileDir: w.env.USERPROFILE!,
    repoRoot: REPO_ROOT,
    providersRoot: null,
    homePaths: [],
    probe,
    io: worldIo(w),
    write: o.write ?? guardedWriteIo(w.base),
    store,
    lock: new NamedPipeWriterLock(w.lockDigest),
    helper,
    helperC0,
    oracle: TEST_PROCESS_ORACLE,
    currentUserSidDigest: w.userSidDigest,
    newRootId: () => randomUUID(),
  });
  return o.checkpoint === undefined ? ports : { ...ports, checkpoint: o.checkpoint };
}

// ---------------------------------------------------------------- test-owned child processes

export const WRITER_CHILD = path.join(HERE, '..', 'children', 'writer-child.ts');

export interface OwnChild {
  child: ChildProcess;
  /** Resolves with the first stdout line that is not an evidence line. */
  firstLine: Promise<string | null>;
  /** Resolves when the process has exited (positive observation). */
  exited: Promise<number | null>;
  ended: () => boolean;
  /** A-025-02: creation evidence lines the child printed right after each of its own exclusive creations. */
  evidence: ChildEvidence[];
}

export interface ChildEvidence {
  rel: string;
  kind: 'dir' | 'file' | 'helper-dir';
  identity: Identity;
}

/** Parses one child evidence line ({"evidence":{rel,kind,identity}}); null for any other line. */
export function parseEvidenceLine(line: string): ChildEvidence | null {
  let o: unknown;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof o !== 'object' || o === null || Object.keys(o).length !== 1 || !('evidence' in o)) return null;
  const e = (o as { evidence: unknown }).evidence as { rel?: unknown; kind?: unknown; identity?: unknown } | null;
  if (e === null || typeof e !== 'object' || typeof e.rel !== 'string' || typeof e.identity !== 'string') return null;
  if (e.kind !== 'dir' && e.kind !== 'file' && e.kind !== 'helper-dir') return null;
  const id = parseIdentityText(e.identity);
  return id === null ? null : { rel: e.rel, kind: e.kind, identity: id };
}

/** Starts a test-owned Node child (no shell). The run token ties it to this run's gate file. */
export function startOwnChild(args: object, role = 'writer child'): OwnChild {
  const child = spawn(process.execPath, [WRITER_CHILD, JSON.stringify(args)], { stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true, cwd: REPO_ROOT });
  rememberOwnPid(child.pid);
  let done = false;
  const exited = new Promise<number | null>((r) => child.once('exit', (code) => {
    done = true;
    r(code);
  }));
  const evidence: ChildEvidence[] = [];
  const firstLine = new Promise<string | null>((r) => {
    let buf = '';
    child.stdout!.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      for (let i = buf.indexOf('\n'); i !== -1; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        const ev = parseEvidenceLine(line);
        if (ev !== null) evidence.push(ev);
        else r(line);
      }
    });
    child.once('exit', () => r(buf.length > 0 ? buf : null));
  });
  child.stderr!.resume();
  const own: OwnChild = { child, firstLine, exited, ended: () => done, evidence };
  // A-025-06: registered at its start; only its own handle can end it.
  currentLedger().track(childProcessTracked(role, child, exited, () => done));
  return own;
}

/** Ends a child this run started, by its own handle; resolves when its exit was observed (or false after the bound). */
export async function endOwnChild(c: OwnChild, boundMs = 10_000): Promise<boolean> {
  if (c.ended()) return true;
  c.child.kill();
  const t = new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), boundMs).unref());
  return (await Promise.race([c.exited.then(() => 'exited' as const), t])) === 'exited';
}

// ---------------------------------------------------------------- fixture readiness (production evaluation, fixture anchors)

export interface FixtureReadiness {
  status: string;
  reason: string;
  trust: string;
  r: string | null;
  d: string | null;
  finding: string | null;
  view: string;
}

/**
 * Production readiness evaluation of one fixture work root: the S2
 * validator, one run of the read-only probe over the work root's chain
 * and the fixture journal's chain, and the trusted journal reader with its
 * G1 to G6 consistent view. Two substitutions only, both fixture-bound:
 * the environment anchors (fixture profile and %LOCALAPPDATA%) and the
 * writer pipe's name (the fixture world's random name). Read-only.
 */
export async function fixtureReadiness(w: FixtureWorld, workRoot: string = w.workRoot): Promise<FixtureReadiness> {
  const env = createEnvView(w.env, 'win32');
  const prepared = prepareWorkRoot({ platform: 'win32', env, profileDir: w.env.USERPROFILE!, repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured: workRoot, io: worldIo(w) });
  if (prepared.needs === null) {
    const o = prepared.finish(null);
    return { status: o.report.status, reason: o.report.reason, trust: 'NOT_READ', r: null, d: null, finding: null, view: 'not-run' };
  }
  const plan = planJournal('win32', env, os.homedir());
  const nodes = buildProbeTree([...prepared.needs.targets, ...plan.targets]);
  const sec = await runProbe(nodes, prepared.needs.volumeRoot);
  const ev = await evaluateJournalEvidence({ platform: 'win32', plan, prepared, answer: { nodes, result: sec }, configured: workRoot, writerPresence: () => new NamedPipeWriterLock(w.lockDigest).probe() });
  const rec = ev.journal.recovery;
  return { status: ev.workRoot.status, reason: ev.workRoot.reason, trust: ev.journal.trust, r: rec?.r ?? null, d: rec?.d ?? null, finding: rec?.finding ?? null, view: ev.journal.view.reason };
}

/** The fixture journal's bytes (local only; never reported). */
export function journalBytes(w: FixtureWorld): Buffer | null {
  try {
    return fs.readFileSync(w.location.file);
  } catch {
    return null;
  }
}

/** Every helper this world's fixture journal records, as a queried-only process (A-025-06). */
export function journalHelperProcesses(w: Pick<FixtureWorld, 'location'>): TrackedProcess[] {
  let b: Buffer;
  try {
    b = fs.readFileSync(w.location.file);
  } catch {
    return [];
  }
  const out: TrackedProcess[] = [];
  let start = 0;
  for (let i = b.indexOf(0x0a); i !== -1; i = b.indexOf(0x0a, start)) {
    const r = parseLine(b.subarray(start, i));
    start = i + 1;
    if (r.ok && r.record.kind === 'workroot-helper') {
      rememberOwnPid(r.record.pid);
      out.push(oracleTracked(`helper pid recorded in the fixture journal (${r.record.rootId.slice(0, 8)})`, r.record.pid, r.record.creationTime, TEST_PROCESS_ORACLE));
    }
  }
  return out;
}

/** 005B.3E.2: the workroot-helper records of this world's fixture journal, in order (pid and creation time; local only). */
export function journalHelperRecords(w: Pick<FixtureWorld, 'location'>): { rootId: string; pid: number; creationTime: string }[] {
  let b: Buffer;
  try {
    b = fs.readFileSync(w.location.file);
  } catch {
    return [];
  }
  const out: { rootId: string; pid: number; creationTime: string }[] = [];
  let start = 0;
  for (let i = b.indexOf(0x0a); i !== -1; i = b.indexOf(0x0a, start)) {
    const r = parseLine(b.subarray(start, i));
    start = i + 1;
    if (r.ok && r.record.kind === 'workroot-helper') {
      rememberOwnPid(r.record.pid);
      out.push({ rootId: r.record.rootId, pid: r.record.pid, creationTime: r.record.creationTime });
    }
  }
  return out;
}

/**
 * 005B.3E.2 (A-025-08): the test's own query of one recorded helper
 * through the test-only process query. Ended only on a positive answer (no
 * process with that ID, or another creation time); a query error or a
 * malformed answer is unknown; never ends anything.
 */
export async function queryRecordedHelper(h: { pid: number; creationTime: string }): Promise<{ state: 'alive' | 'ended' | 'unknown'; how: string }> {
  let a: OracleAnswer;
  try {
    a = await TEST_PROCESS_ORACLE.query(h.pid);
  } catch (e) {
    return { state: 'unknown', how: `process query failed (${e instanceof Error ? e.message : String(e)})` };
  }
  if (a.kind === 'no-process') return { state: 'ended', how: 'the process query reports no process with this ID' };
  if (a.kind === 'error') return { state: 'unknown', how: `process query error (${a.code})` };
  if (!/^[1-9][0-9]{0,19}$/.test(a.creationTime)) return { state: 'unknown', how: 'process query answer malformed' };
  if (a.creationTime !== h.creationTime) return { state: 'ended', how: 'the ID now belongs to a process with another creation time' };
  return { state: 'alive', how: 'the same process (pid and creation time) is running' };
}

/** Helper process IDs recorded in this world's own fixture journal: processes started by a process this run started. */
export function rememberJournalHelperPids(w: FixtureWorld): number[] {
  const b = journalBytes(w);
  if (b === null) return [];
  const out: number[] = [];
  for (const line of b.toString('utf8').split('\n')) {
    try {
      const o = JSON.parse(line) as { kind?: string; pid?: number };
      if (o.kind === 'workroot-helper' && typeof o.pid === 'number') {
        rememberOwnPid(o.pid);
        out.push(o.pid);
      }
    } catch {
      /* torn or empty line */
    }
  }
  return out;
}

/** The complete, digest-valid records of a world's fixture journal (a torn tail is ignored). */
function journalRecords(w: FixtureWorld): JournalRecord[] {
  const b = journalBytes(w);
  if (b === null) return [];
  const out: JournalRecord[] = [];
  let start = 0;
  for (let i = b.indexOf(0x0a); i !== -1; i = b.indexOf(0x0a, start)) {
    const r = parseLine(b.subarray(start, i));
    if (r.ok) out.push(r.record);
    start = i + 1;
  }
  return out;
}

/**
 * A-025-02: creation evidence for a work-root object from this world's own
 * fixture journal, written by this run's writer: the identity the helper
 * returned (workroot-created), or the creating descriptor's identity of
 * the marker (workroot-marker) or the attempts folder (workroot-ready),
 * for the transactions whose intent names this path. Ambiguous or missing
 * records give no evidence. The identity must still equal the object at
 * the path when it is registered (FixtureBase.record).
 */
export function journalEvidenceFor(w: FixtureWorld, rel: string): CreationEvidence | null {
  const parts = rel.split('\\');
  const digest = workRootPathDigest(w.base.abs(parts[0]!), 'win32');
  if (digest === null || parts.length > 2) return null;
  const recs = journalRecords(w);
  const ids = new Set(recs.filter((r) => r.kind === 'workroot-intent' && r.pathDigest === digest).map((r) => r.rootId));
  const sub = parts[1] ?? '';
  const found: { kind: string; rootId: string; identity: FileIdentity }[] = [];
  for (const r of recs) {
    if (!ids.has(r.rootId)) continue;
    if (sub === '' && r.kind === 'workroot-created') found.push({ kind: r.kind, rootId: r.rootId, identity: r.identity });
    if (sub === 'boardroom-work-root.json' && r.kind === 'workroot-marker') found.push({ kind: r.kind, rootId: r.rootId, identity: r.markerIdentity });
    if (sub === 'attempts' && r.kind === 'workroot-ready') found.push({ kind: r.kind, rootId: r.rootId, identity: r.attemptsIdentity });
  }
  if (found.length === 0 || found.some((f) => !identityEquals(f.identity, found[0]!.identity))) return null;
  const id = identityFromFileIdentity(found[0]!.identity);
  return id === null ? null : { kind: 'journal-record', record: `${found[0]!.kind} ${found[0]!.rootId.slice(0, 8)}`, identity: id };
}

/**
 * Registers a work root the writer routine's helper created, with the
 * journal's evidence. 008F (F-008F-2): during a transaction this is called
 * only at the `after-created` checkpoint, once the workroot-created record
 * exists. Before that (`after-result`) there is no evidence yet, and a
 * registration as "observed" is final: the marker write below the folder
 * was then refused and the folder could not be removed.
 */
export function registerJournaledRoot(w: FixtureWorld, name: string, descriptor: string): void {
  if (w.base.registered().some((o) => o.rel.toLowerCase() === name.toLowerCase())) return;
  w.base.adopt(name, 'helper-dir', journalEvidenceFor(w, name), { why: 'no workroot-created record of this run names it', descriptor });
}

/**
 * Registers every object of the fixed world layout a child or the routine
 * may have created. A-025-02: each one with the best creation evidence this
 * run has (the creating child's evidence line, else this world's journal);
 * anything present without evidence is registered as observed and is
 * never removed automatically.
 */
export function adoptWorldObjects(w: FixtureWorld, workRootNames: readonly string[] = [path.win32.basename(w.workRoot)], children: readonly OwnChild[] = []): void {
  const rel = (p: string) => path.win32.relative(w.base.path, p);
  const known = w.base.registered().map((o) => o.rel.toLowerCase());
  const tryAdopt = (r: string, kind: 'dir' | 'file' | 'helper-dir') => {
    if (known.includes(r.toLowerCase())) return;
    const fromChild = children.flatMap((c) => c.evidence).find((e) => e.rel.toLowerCase() === r.toLowerCase() && e.kind === kind);
    const ev: CreationEvidence | null = fromChild !== undefined ? { kind: 'child-record', identity: fromChild.identity } : journalEvidenceFor(w, r);
    w.base.adopt(r, kind, ev, { why: 'present, but no creation evidence from this run names it' });
  };
  for (const f of w.location.folders) tryAdopt(rel(f), 'dir');
  tryAdopt(rel(w.location.file), 'file');
  for (const n of workRootNames) {
    tryAdopt(n, 'helper-dir');
    tryAdopt(`${n}\\attempts`, 'dir');
    tryAdopt(`${n}\\boardroom-work-root.json`, 'file');
  }
}

/** A world for another work root sharing the same journal and pipe (S3-W12, W26). */
export function sibling(w: FixtureWorld, name: string): FixtureWorld {
  return { ...w, workRoot: w.base.abs(name) };
}

/** The request a test-owned writer child needs for a world. */
export function childWorld(w: FixtureWorld): { workRoot: string; env: Record<string, string>; lockDigest: string; userSidDigest: string; profile: string; lad: string } {
  return { workRoot: w.workRoot, env: w.env, lockDigest: w.lockDigest, userSidDigest: w.userSidDigest, profile: w.location.profile, lad: w.location.anchor };
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
