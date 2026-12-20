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
import { buildProbeInvocation, createWindowsProbe, defaultRunner, type MetadataProbe, parseProbeOutput, type SecurityProbeResult, windowsPowerShellPathFor } from '../../../src/readiness/metadata-probe.ts';
import { NATIVE_WORK_ROOT_IO, prepareWorkRoot } from '../../../src/readiness/work-root.ts';
import { ancestorIdentityFromStats } from '../../../src/workroot/file-identity.ts';
import { authorizationFrame, awaitExit, type HelperLauncher, type HelperResult, parseReady, parseResult, READY_TIMEOUT_MS, RESULT_TIMEOUT_MS, STREAM_COMPLETION_MS, type HelperReady } from '../../../src/workroot/helper-protocol.ts';
import { createProductionHelperLauncher, createTestVariantHelperLauncher, type TestVariantOptions } from '../../../src/workroot/helper-native.ts';
import { buildWorkRootPorts, NODE_WORK_ROOT_WRITE_IO, type WorkRootWriteIo } from '../../../src/workroot/integration.ts';
import { FileJournalStore, type JournalFsOps, NODE_JOURNAL_FS } from '../../../src/workroot/journal-file.ts';
import { journalLocationAt, type JournalLocation } from '../../../src/workroot/journal-location.ts';
import { type AncestorIdentity, sha256Hex } from '../../../src/workroot/journal-schema.ts';
import type { OracleAnswer, ProcessOracle } from '../../../src/workroot/replay.ts';
import { NamedPipeWriterLock } from '../../../src/workroot/writer-lock.ts';
import type { WorkRootPorts } from '../../../src/workroot/creation.ts';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT } from '../../../src/readiness/metadata-probe.ts';
import { type AttributeFact, type BoundaryPorts, componentsOf, type FixtureBase, type SecurityFact, type StatFact } from './boundary.ts';
import type { RemovePorts } from './cleanup.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..', '..');

// ---------------------------------------------------------------- the probe (read-only)

const systemRoot = (): string => process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows';

/** One run of the read-only probe script on a tree of nodes (never through createWindowsProbe's production request validation: fixture-rooted trees). */
export async function runProbe(nodes: ProbeNode[], volumeRoot: string | null): Promise<SecurityProbeResult | null> {
  if (nodes.length === 0) return { token: null, volume: null, paths: [], error: null };
  const inv = buildProbeInvocation({ systemRoot: systemRoot(), parentEnv: process.env }, [], { nodes, volumeRoot });
  const r = await defaultRunner(inv.executable, inv.args, inv.env, 120_000);
  if (r.code !== 0 || r.spawnError !== null) return null;
  const out = parseProbeOutput(r.stdout, 0, nodes.length, nodes.map((n) => n.acl));
  return out.security ?? null;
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

export function windowsRemovePorts(b: BoundaryPorts = windowsBoundaryPorts()): RemovePorts {
  return { lstat: b.lstat, attributes: b.attributes, rmdir: (p) => fs.rmdirSync(p), unlink: (p) => fs.unlinkSync(p) };
}

/** The token of the current process as the probe reports it (user SID kept in memory only). */
export async function currentToken(): Promise<SecurityProbeResult['token']> {
  const t = os.tmpdir();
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
}

/**
 * One helper start with the go-handshake, outside the journal routine
 * (rows that test the helper itself). `go: false` closes input without
 * authorizing (S3-W30); `beforeGo` runs while the helper waits.
 */
export async function runHelperDirect(launcher: HelperLauncher, ancestors: AncestorIdentity[] | null, o: { go?: boolean; beforeGo?: (pid: number, ready: HelperReady) => Promise<void>; afterGo?: () => Promise<void> } = {}): Promise<DirectRun> {
  const out: DirectRun = { started: false, blocked: null, ready: null, result: null, violation: null, exitCode: null, completion: 'not-run', pid: null };
  const s = await launcher.spawn();
  out.pid = s.spawnedPid;
  rememberOwnPid(s.spawnedPid);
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
  } else {
    const frame = authorizationFrame(ancestors);
    if (frame === null) throw new Error('the ancestor chain cannot be stated as an authorization frame');
    const sent = await s.sendGo(frame);
    if (sent.kind !== 'sent') out.violation = `go not sent (${sent.detail})`;
    if (o.afterGo !== undefined) await o.afterGo();
    const line = await s.readLine(RESULT_TIMEOUT_MS);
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
  const l = createTestVariantHelperLauncher(target, { descriptor, fault, tempRoot: os.tmpdir() }, process.env);
  if (!l.ok) throw new Error(`test-variant helper not usable: ${l.reason}`);
  return l.launcher;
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
 * would refuse. Native rows therefore prove helper, NTFS, journal and lock
 * behaviour, never the separation of a real location (RW rows, S4).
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
  return { base, workRoot: base.abs(LAYOUT.workRoot), env: { USERPROFILE: profile, LOCALAPPDATA: lad, SystemRoot: systemRoot() }, location: l.location, lockDigest: randomBytes(32).toString('hex'), userSidDigest: sha256Hex(token.userSid) };
}

/** Write io that checks the boundary before each C5/C6 write and registers the result. */
export function guardedWriteIo(base: FixtureBase, inner: WorkRootWriteIo = NODE_WORK_ROOT_WRITE_IO): WorkRootWriteIo {
  const rel = (p: string): string => path.win32.relative(base.path, p);
  return {
    mkdirExclusive: (p) => {
      const r = base.mkdir(rel(p), { mkdir: (x) => inner.mkdirExclusive(x) });
      if (!r.ok) throw Object.assign(new Error(r.reason), { code: r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
    },
    createExclusiveFile: (p, bytes) => {
      const holder: { stats: ReturnType<WorkRootWriteIo['createExclusiveFile']> | null } = { stats: null };
      const r = base.createFile(rel(p), (abs) => {
        holder.stats = inner.createExclusiveFile(abs, bytes);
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
      const holder = { fd: -1 };
      const r = base.createFile(rel(p), (abs) => {
        holder.fd = inner.open(abs, flags, mode);
      });
      if (!r.ok) throw Object.assign(new Error(r.reason), { code: r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
      return holder.fd;
    },
  };
}

/** The S3.3 ports for a fixture world (real probe, real helper, real named pipe under a fixture-only name, real file journal). */
export function worldPorts(w: FixtureWorld, helper: HelperLauncher, helperC0: Parameters<typeof buildWorkRootPorts>[0]['helperC0'], o: { checkpoint?: WorkRootPorts['checkpoint']; journalFs?: JournalFsOps; write?: WorkRootWriteIo } = {}): WorkRootPorts {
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
    io: NATIVE_WORK_ROOT_IO,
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
  /** Resolves with the first stdout line. */
  firstLine: Promise<string | null>;
  /** Resolves when the process has exited (positive observation). */
  exited: Promise<number | null>;
  ended: () => boolean;
}

/** Starts a test-owned Node child (no shell). The run token ties it to this run's gate file. */
export function startOwnChild(args: object): OwnChild {
  const child = spawn(process.execPath, [WRITER_CHILD, JSON.stringify(args)], { stdio: ['pipe', 'pipe', 'pipe'], shell: false, windowsHide: true, cwd: REPO_ROOT });
  rememberOwnPid(child.pid);
  let done = false;
  const exited = new Promise<number | null>((r) => child.once('exit', (code) => {
    done = true;
    r(code);
  }));
  const firstLine = new Promise<string | null>((r) => {
    let buf = '';
    child.stdout!.on('data', (d: Buffer) => {
      buf += d.toString('utf8');
      const i = buf.indexOf('\n');
      if (i !== -1) r(buf.slice(0, i));
    });
    child.once('exit', () => r(buf.length > 0 ? buf : null));
  });
  child.stderr!.resume();
  return { child, firstLine, exited, ended: () => done };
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
  const prepared = prepareWorkRoot({ platform: 'win32', env, profileDir: w.env.USERPROFILE!, repoRoot: REPO_ROOT, providersRoot: null, homePaths: [], configured: workRoot, io: NATIVE_WORK_ROOT_IO });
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

/** Registers every object of the fixed world layout a child or the routine may have created (each from this process's own lstat). */
export function adoptWorldObjects(w: FixtureWorld, workRootNames: readonly string[] = [path.win32.basename(w.workRoot)]): void {
  const rel = (p: string) => path.win32.relative(w.base.path, p);
  const known = w.base.registered().map((o) => o.rel.toLowerCase());
  const tryAdopt = (r: string, kind: 'dir' | 'file' | 'helper-dir') => {
    if (!known.includes(r.toLowerCase())) w.base.adopt(r, kind);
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
