/**
 * Process-tree observation and termination (proposal 7.2 and 7.4, tests T12 to T15, T22).
 *
 * POSIX: the provider process is started as a process-group leader
 * (spawn detached: true). Stop sends SIGTERM to the group and to every
 * observed descendant outside the group, waits a short grace period, then
 * sends SIGKILL, re-checking process identity before every signal.
 *
 * Windows: there are no POSIX signals. Stop is hard termination with
 * %SystemRoot%\System32\taskkill.exe /PID <pid> /T /F, followed by a
 * per-PID taskkill for observed descendants that taskkill /T can no longer
 * reach (for example a grandchild whose parent already exited). Process
 * identity (creation time) is read through Get-CimInstance Win32_Process
 * using the absolute Windows PowerShell path, to detect PID reuse.
 *
 * Coverage is "observed processes only": a process that was never observed
 * (for example one that escaped before the first snapshot) cannot be claimed
 * as contained. Windows Job Objects would close that gap; they need a native
 * helper, which is out of scope (decision D6). This module only ever signals
 * processes whose identity still matches what was observed.
 *
 * Identity rules (Assignment 002.1, F-002): a PID alone never authorizes a
 * signal. A process is signalled only when its recorded start token matches
 * the running process ('alive'), or, for the root only, while this process
 * still holds the root's unreaped child handle. A missing start token
 * ('unverified') or a failed process list ('inspection-failed') leaves the
 * target unsignalled and reported as uncertain, which the caller records as
 * unresolved work. Residual risk: a check-then-signal race of a few
 * milliseconds remains for descendants, as with any PID-based signal.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isUncertainState, type ProcessIdentity, type ProcessState, type TerminationTarget, type TreeTerminationEvidence } from './types.ts';

export interface ProcEntry {
  pid: number;
  ppid: number;
  pgid: number | null;
  startToken: string | null;
  zombie: boolean;
}

export interface ProcessSnapshot {
  method: 'linux-proc' | 'posix-ps' | 'windows-cim';
  takenAt: string;
  entries: Map<number, ProcEntry>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function execFileText(file: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        const code = err === null ? 0 : typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number' ? ((err as unknown as { code: number }).code) : null;
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

// ---------------------------------------------------------------------------
// Linux /proc
// ---------------------------------------------------------------------------

/** Thrown when /proc could not be read for a reason other than "no such process". */
class InspectionError extends Error {}

function readLinuxStat(pid: number): ProcEntry | null {
  let raw: string;
  try {
    raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ESRCH') return null;
    throw new InspectionError(`cannot read process ${pid}: ${code ?? 'error'}`);
  }
  // Format: pid (comm) state ppid pgrp ... ; comm may contain spaces and parentheses.
  const close = raw.lastIndexOf(')');
  if (close < 0) return null;
  const fields = raw.slice(close + 2).split(' ');
  // fields[0]=state (field 3), fields[1]=ppid (4), fields[2]=pgrp (5), fields[19]=starttime (22)
  const state = fields[0] ?? '?';
  return {
    pid,
    ppid: Number(fields[1]),
    pgid: Number(fields[2]),
    startToken: fields[19] ?? null,
    zombie: state === 'Z' || state === 'X',
  };
}

function snapshotLinux(): ProcessSnapshot {
  const entries = new Map<number, ProcEntry>();
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    let e: ProcEntry | null = null;
    try {
      e = readLinuxStat(Number(name));
    } catch {
      continue; // unreadable entry: not ours to judge here
    }
    if (e !== null) entries.set(e.pid, e);
  }
  return { method: 'linux-proc', takenAt: nowIso(), entries };
}

// ---------------------------------------------------------------------------
// Other POSIX (macOS): /bin/ps
// ---------------------------------------------------------------------------

async function snapshotPs(): Promise<ProcessSnapshot | null> {
  const r = await execFileText('/bin/ps', ['-A', '-o', 'pid=,ppid=,pgid=,stat=,lstart='], 10_000);
  if (r.code !== 0) return null;
  const entries = new Map<number, ProcEntry>();
  for (const line of r.stdout.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(line);
    if (m === null) continue;
    const pid = Number(m[1]);
    entries.set(pid, { pid, ppid: Number(m[2]), pgid: Number(m[3]), startToken: m[5] ?? null, zombie: (m[4] ?? '').startsWith('Z') });
  }
  return { method: 'posix-ps', takenAt: nowIso(), entries };
}

// ---------------------------------------------------------------------------
// Windows: Get-CimInstance Win32_Process (ids and creation time only)
// ---------------------------------------------------------------------------

export function windowsSystemRoot(): string {
  const root = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? 'C:\\Windows';
  return /^[A-Za-z]:\\/.test(root) ? root : 'C:\\Windows';
}

export function windowsTaskkillPath(): string {
  return path.win32.join(windowsSystemRoot(), 'System32', 'taskkill.exe');
}

export function windowsPowerShellPath(): string {
  return path.win32.join(windowsSystemRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** Fixed command: selects only ProcessId, ParentProcessId and CreationDate (no names, no command lines). */
const CIM_COMMAND =
  "Get-CimInstance -ClassName Win32_Process | ForEach-Object { $d = ''; if ($_.CreationDate) { $d = $_.CreationDate.ToUniversalTime().ToString('o') }; '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $d }";

async function snapshotWindows(): Promise<ProcessSnapshot | null> {
  const r = await execFileText(windowsPowerShellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', CIM_COMMAND], 20_000);
  if (r.code !== 0) return null;
  const entries = new Map<number, ProcEntry>();
  for (const line of r.stdout.split(/\r?\n/)) {
    const m = /^(\d+) (\d+) ?(\S*)$/.exec(line.trim());
    if (m === null) continue;
    const pid = Number(m[1]);
    entries.set(pid, { pid, ppid: Number(m[2]), pgid: null, startToken: m[3] !== undefined && m[3].length > 0 ? m[3] : null, zombie: false });
  }
  return { method: 'windows-cim', takenAt: nowIso(), entries };
}

export async function snapshotProcesses(platform: NodeJS.Platform = process.platform): Promise<ProcessSnapshot | null> {
  try {
    if (platform === 'linux') return snapshotLinux();
    if (platform === 'win32') return await snapshotWindows();
    return await snapshotPs();
  } catch {
    return null;
  }
}

/** Injectable process inspection (tests use it to simulate failed or ambiguous inspection). */
export interface InspectDeps {
  /** Replaces the platform process snapshot. Returning null simulates a failed inspection. */
  snapshot?: (platform: NodeJS.Platform) => Promise<ProcessSnapshot | null>;
}

/**
 * Identity of one process, or null if it is not running.
 * startToken is null when the process exists but its start time could not
 * be read; callers must treat such an identity as unverified (F-002).
 */
export async function getIdentity(pid: number, platform: NodeJS.Platform = process.platform, deps: InspectDeps = {}): Promise<ProcessIdentity | null> {
  if (platform === 'linux' && deps.snapshot === undefined) {
    let e: ProcEntry | null;
    try {
      e = readLinuxStat(pid);
    } catch {
      return { pid, startToken: null };
    }
    if (e === null || e.zombie) return null;
    return { pid, startToken: e.startToken };
  }
  if (!pidExists(pid)) return null;
  const snap = await (deps.snapshot ?? snapshotProcesses)(platform);
  const e = snap?.entries.get(pid);
  if (snap !== null && e === undefined) return null;
  return { pid, startToken: e?.startToken ?? null };
}

/** Descendants of rootPid in a snapshot (parent-PID walk). On Windows, children must not predate their parent. */
export function descendantsOf(snapshot: ProcessSnapshot, rootPid: number): ProcEntry[] {
  const children = new Map<number, ProcEntry[]>();
  for (const e of snapshot.entries.values()) {
    if (e.pid === e.ppid) continue;
    const list = children.get(e.ppid) ?? [];
    list.push(e);
    children.set(e.ppid, list);
  }
  const out: ProcEntry[] = [];
  const seen = new Set<number>([rootPid]);
  const queue: ProcEntry[] = [];
  const root = snapshot.entries.get(rootPid);
  for (const c of children.get(rootPid) ?? []) queue.push(c);
  while (queue.length > 0) {
    const e = queue.shift()!;
    if (seen.has(e.pid)) continue;
    const parent = e.ppid === rootPid ? root : snapshot.entries.get(e.ppid);
    // Windows parent PIDs can be stale (parent exited and the PID was reused):
    // only accept a child created at or after its parent.
    if (snapshot.method === 'windows-cim' && parent?.startToken && e.startToken && e.startToken < parent.startToken) continue;
    seen.add(e.pid);
    out.push(e);
    for (const c of children.get(e.pid) ?? []) queue.push(c);
  }
  return out;
}

/** Group members (POSIX) other than the leader. */
export function groupMembers(snapshot: ProcessSnapshot, pgid: number): ProcEntry[] {
  return [...snapshot.entries.values()].filter((e) => e.pgid === pgid && e.pid !== pgid);
}

export function pidExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Compare an expected identity with what is currently at that PID (F-002). */
export function classifyEntry(id: ProcessIdentity, e: ProcEntry | undefined): ProcessState {
  if (e === undefined || e.zombie) return 'dead';
  if (id.startToken === null || e.startToken === null) return 'unverified';
  return e.startToken === id.startToken ? 'alive' : 'reused';
}

/**
 * Liveness and identity of each process. Zombies count as dead (they no
 * longer run). Only 'alive' means "confirmed original process, still
 * running": a missing start token gives 'unverified' and a failed process
 * list gives 'inspection-failed', and neither may authorize a signal.
 */
export async function probeStates(ids: readonly ProcessIdentity[], platform: NodeJS.Platform = process.platform, deps: InspectDeps = {}): Promise<Map<number, ProcessState>> {
  const states = new Map<number, ProcessState>();
  if (platform === 'linux' && deps.snapshot === undefined) {
    for (const id of ids) {
      try {
        states.set(id.pid, classifyEntry(id, readLinuxStat(id.pid) ?? undefined));
      } catch {
        states.set(id.pid, 'inspection-failed');
      }
    }
    return states;
  }
  const present: ProcessIdentity[] = [];
  for (const id of ids) {
    // ESRCH: no process holds this PID, so the original is confirmed gone.
    if (pidExists(id.pid)) present.push(id);
    else states.set(id.pid, 'dead');
  }
  if (present.length === 0) return states;
  let snap: ProcessSnapshot | null;
  try {
    snap = await (deps.snapshot ?? snapshotProcesses)(platform);
  } catch {
    snap = null;
  }
  for (const id of present) {
    states.set(id.pid, snap === null ? 'inspection-failed' : classifyEntry(id, snap.entries.get(id.pid)));
  }
  return states;
}

// ---------------------------------------------------------------------------
// Descendant tracker: records every descendant observed while an attempt runs.
// ---------------------------------------------------------------------------

export class DescendantTracker {
  readonly #rootPid: number;
  readonly #platform: NodeJS.Platform;
  readonly #intervalMs: number;
  readonly #posixGroup: boolean;
  readonly #observed = new Map<number, ProcessIdentity>();
  readonly #onNew: ((ids: ProcessIdentity[]) => void) | undefined;
  #running = false;
  #loop: Promise<void> | null = null;
  #wake: (() => void) | null = null;

  constructor(opts: { rootPid: number; platform?: NodeJS.Platform; intervalMs?: number; posixGroup: boolean; onNew?: (ids: ProcessIdentity[]) => void }) {
    this.#rootPid = opts.rootPid;
    this.#platform = opts.platform ?? process.platform;
    this.#intervalMs = opts.intervalMs ?? (this.#platform === 'win32' ? 1000 : 100);
    this.#posixGroup = opts.posixGroup;
    this.#onNew = opts.onNew;
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#loop = (async () => {
      while (this.#running) {
        await this.tick();
        if (!this.#running) break;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, this.#intervalMs);
          this.#wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        this.#wake = null;
      }
    })();
  }

  async tick(): Promise<void> {
    const snap = await snapshotProcesses(this.#platform);
    if (snap === null) return;
    const found = descendantsOf(snap, this.#rootPid);
    if (this.#posixGroup) found.push(...groupMembers(snap, this.#rootPid));
    const fresh: ProcessIdentity[] = [];
    for (const e of found) {
      if (e.zombie || this.#observed.has(e.pid)) continue;
      const id = { pid: e.pid, startToken: e.startToken };
      this.#observed.set(e.pid, id);
      fresh.push(id);
    }
    if (fresh.length > 0) this.#onNew?.(fresh);
  }

  async stop(): Promise<ProcessIdentity[]> {
    this.#running = false;
    this.#wake?.();
    await this.#loop;
    return this.observed();
  }

  observed(): ProcessIdentity[] {
    return [...this.#observed.values()];
  }
}

// ---------------------------------------------------------------------------
// Termination
// ---------------------------------------------------------------------------

export interface TerminateDeps extends InspectDeps {
  /** POSIX signal sender (tests may inject a failing sender to simulate an unkillable survivor). */
  sendSignal?: (pid: number, signal: NodeJS.Signals) => void;
  /** Windows taskkill runner. */
  runTaskkill?: (args: string[]) => Promise<number | null>;
}

export interface TerminateParams {
  root: ProcessIdentity;
  /** Descendants observed earlier (tracker or journal). */
  known?: readonly ProcessIdentity[];
  /** POSIX only: root was started as a process-group leader. */
  posixGroup: boolean;
  /**
   * Ownership evidence for the root that does not depend on start tokens:
   * returns true while this Node process still holds the root's unreaped
   * child handle. While that holds, the operating system cannot give the
   * root's PID to another process (POSIX: the PID stays allocated until the
   * parent reaps it; Windows: the PID is not reused while a handle is open).
   * Absent after a parent restart, where only start tokens can prove identity.
   */
  rootHandleLive?: () => boolean;
  graceMs?: number;
  verifyTimeoutMs?: number;
  platform?: NodeJS.Platform;
  deps?: TerminateDeps;
}

export async function terminateTree(params: TerminateParams): Promise<TreeTerminationEvidence> {
  const platform = params.platform ?? process.platform;
  const graceMs = params.graceMs ?? 500;
  const verifyTimeoutMs = params.verifyTimeoutMs ?? 10_000;
  const startedMs = Date.now();
  const startedAt = nowIso();
  const actions: string[] = [];
  const targets = new Map<number, TerminationTarget>();

  const addTarget = (pid: number, role: TerminationTarget['role'], startToken: string | null): void => {
    if (pid <= 1 || pid === process.pid || targets.has(pid)) return;
    targets.set(pid, { pid, role, startToken, finalState: 'inspection-failed', goneObservedAt: null }); // replaced by the first refresh
  };

  addTarget(params.root.pid, 'root', params.root.startToken);
  for (const k of params.known ?? []) addTarget(k.pid, 'descendant', k.startToken);

  const inspect: InspectDeps = params.deps?.snapshot !== undefined ? { snapshot: params.deps.snapshot } : {};
  const takeSnapshot = async (): Promise<ProcessSnapshot | null> => {
    try {
      return await (inspect.snapshot ?? snapshotProcesses)(platform);
    } catch {
      return null;
    }
  };
  const handleLive = (): boolean => params.rootHandleLive?.() === true;

  /**
   * Root authority (F-002): the root may be signalled, and its tree or group
   * used, only when its identity is confirmed by start token, or this process
   * still holds its unreaped handle. An unverified or uninspectable root is
   * never signalled by PID.
   */
  const rootAuthorized = (s: ProcessState | undefined): boolean => s === 'alive' || handleLive();
  /** POSIX group: usable when the root is confirmed, owned, or confirmed gone (POSIX does not reuse a PID while its process group exists). */
  const groupAuthorized = (s: ProcessState | undefined): boolean => rootAuthorized(s) || s === 'dead';

  const snap = await takeSnapshot();
  if (snap !== null) {
    const rootEntryState = classifyEntry(params.root, snap.entries.get(params.root.pid));
    if (rootEntryState === 'alive' || (handleLive() && snap.entries.has(params.root.pid))) {
      for (const d of descendantsOf(snap, params.root.pid)) addTarget(d.pid, 'descendant', d.startToken);
    }
    if (platform !== 'win32' && params.posixGroup && groupAuthorized(rootEntryState)) {
      for (const g of groupMembers(snap, params.root.pid)) addTarget(g.pid, 'group-member', g.startToken);
    }
  }

  const ids = (): ProcessIdentity[] => [...targets.values()].map((t) => ({ pid: t.pid, startToken: t.startToken }));
  const refresh = async (): Promise<Map<number, ProcessState>> => {
    const states = await probeStates(ids(), platform, inspect);
    // The owned handle confirms the root itself while it is unreaped.
    const root = targets.get(params.root.pid);
    if (root !== undefined && handleLive() && states.get(root.pid) !== 'dead') states.set(root.pid, 'alive');
    for (const t of targets.values()) {
      const s = states.get(t.pid) ?? 'inspection-failed';
      if ((s === 'dead' || s === 'reused') && t.goneObservedAt === null) t.goneObservedAt = nowIso();
      t.finalState = s;
    }
    return states;
  };

  let states = await refresh();
  const rootState = states.get(params.root.pid);
  const rootAuthority: TreeTerminationEvidence['rootAuthority'] = handleLive() ? 'owned-handle' : rootState === 'alive' ? 'identity-match' : 'none';
  for (const t of targets.values()) {
    if (t.finalState === 'unverified' || t.finalState === 'inspection-failed') actions.push(`${t.role} ${t.finalState}: not signalled`);
  }

  if (platform === 'win32') {
    const runTaskkill =
      params.deps?.runTaskkill ??
      (async (args: string[]) => (await execFileText(windowsTaskkillPath(), args, 30_000)).code);
    if (rootState === 'alive' && rootAuthorized(rootState)) {
      const code = await runTaskkill(['/PID', String(params.root.pid), '/T', '/F']);
      actions.push(`taskkill /PID <root> /T /F -> exit ${code}`);
    } else {
      actions.push(`root ${rootState ?? 'inspection-failed'}; tree kill of root skipped`);
    }
    states = await refresh();
    for (const t of targets.values()) {
      if (t.role === 'root' || states.get(t.pid) !== 'alive') continue;
      const code = await runTaskkill(['/PID', String(t.pid), '/T', '/F']);
      actions.push(`taskkill /PID <observed descendant> /T /F -> exit ${code}`);
    }
  } else {
    const send =
      params.deps?.sendSignal ??
      ((pid: number, sig: NodeJS.Signals) => {
        process.kill(pid, sig);
      });
    const signalAll = async (sig: NodeJS.Signals): Promise<void> => {
      states = await refresh();
      if (params.posixGroup && groupAuthorized(states.get(params.root.pid))) {
        try {
          send(-params.root.pid, sig);
          actions.push(`${sig} -> process group`);
        } catch (err) {
          actions.push(`${sig} -> process group failed (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
        }
      }
      for (const t of targets.values()) {
        if (states.get(t.pid) !== 'alive') continue;
        if (t.role === 'group-member' || (t.role === 'root' && params.posixGroup && sig === 'SIGTERM')) continue;
        try {
          send(t.pid, sig);
          actions.push(`${sig} -> ${t.role}`);
        } catch (err) {
          actions.push(`${sig} -> ${t.role} failed (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
        }
      }
    };
    await signalAll('SIGTERM');
    const graceEnd = Date.now() + graceMs;
    while (Date.now() < graceEnd) {
      states = await refresh();
      if ([...states.values()].every((s) => s !== 'alive')) break;
      await sleep(25);
    }
    if ([...states.values()].some((s) => s === 'alive') || params.posixGroup) await signalAll('SIGKILL');
  }

  // Verification loop: keep checking (and, on POSIX, re-killing late group members).
  const verifyEnd = Date.now() + verifyTimeoutMs;
  let lastKillMs = Date.now();
  for (;;) {
    if (platform !== 'win32' && params.posixGroup && groupAuthorized(states.get(params.root.pid))) {
      const s2 = await takeSnapshot();
      if (s2 !== null) for (const g of groupMembers(s2, params.root.pid)) if (!g.zombie) addTarget(g.pid, 'group-member', g.startToken);
    }
    states = await refresh();
    const alive = [...targets.values()].filter((t) => states.get(t.pid) === 'alive');
    if (alive.length === 0 || Date.now() >= verifyEnd) break;
    if (Date.now() - lastKillMs > 250) {
      lastKillMs = Date.now();
      if (platform === 'win32') {
        const runTaskkill = params.deps?.runTaskkill ?? (async (args: string[]) => (await execFileText(windowsTaskkillPath(), args, 30_000)).code);
        for (const t of alive) {
          const code = await runTaskkill(['/PID', String(t.pid), '/T', '/F']);
          actions.push(`taskkill retry /PID <${t.role}> -> exit ${code}`);
        }
      } else {
        const send = params.deps?.sendSignal ?? ((pid: number, sig: NodeJS.Signals) => process.kill(pid, sig));
        for (const t of alive) {
          try {
            send(t.pid, 'SIGKILL');
          } catch {
            /* recorded through final state */
          }
        }
      }
    }
    await sleep(platform === 'win32' ? 200 : 50);
  }

  const list = [...targets.values()];
  const survivors = list.filter((t) => t.finalState === 'alive').map((t) => t.pid);
  const uncertain = list.filter((t) => isUncertainState(t.finalState)).map((t) => t.pid);
  const unknown = uncertain.length > 0;
  const endedMs = Date.now();
  return {
    platform,
    method: platform === 'win32' ? 'windows-taskkill' : 'posix-process-group',
    startedAt,
    endedAt: nowIso(),
    durationMs: endedMs - startedMs,
    rootPid: params.root.pid,
    targets: list,
    survivors,
    status: survivors.length > 0 ? 'survivors' : unknown ? 'unknown' : 'contained',
    uncertain,
    rootAuthority,
    coverage: 'observed-processes-only',
    actions,
  };
}
