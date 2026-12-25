/**
 * Shared world of the attempt suite (Assignment 010B). Cloud evidence only:
 * a journal-created work root on a simulated C:\ drive, an emulated probe, the
 * protocol-only fake launcher and the fake provider. Nothing here proves
 * anything about NTFS, Windows permissions or real containment.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AttemptFolders, type AttemptFoldersOptions } from '../../src/attempts/attempt-folders.ts';
import { type AttemptFs, type AttemptHooks, NATIVE_ATTEMPT_FS } from '../../src/attempts/root.ts';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { type HarnessContext, runAttempt } from '../../src/m0/spawn-attempt.ts';
import type { AttemptResult } from '../../src/m0/types.ts';
import type { MetadataProbe, SecurityPathResult } from '../../src/readiness/metadata-probe.ts';
import type { Presence } from '../../src/workroot/writer-lock.ts';
import { cloudContainment, type FakeSpecOptions, harness, HOST_INSPECTION, IS_WINDOWS, newRunId, tempDir, winFakeSpec } from '../m0a/helpers.ts';
import { bindDrive, emulatedProbe, REPO_ROOT, SDDL_B, WORK_ROOT } from '../readiness/helpers.ts';
import { world, type World } from '../s3/support/integration-world.ts';

/** The launcher, the drive and the probe are emulated; a Windows host runs none of this. */
export const SKIP = IS_WINDOWS ? 'cloud-only: emulated Windows parts' : false;
export const ATTEMPTS = `${WORK_ROOT}\\attempts`;

export interface Bench {
  x: World;
  /** Host path of a simulated Windows path. */
  host: (p: string) => string;
  journal: string;
  registry: AttemptRegistry;
  folders: AttemptFolders;
  ctx: HarnessContext;
  runId: string;
  /** Probe answers to replace, by full simulated path or by a name at the end of it. */
  answers: Map<string, Partial<SecurityPathResult>>;
  /** Every mutating file-system call, in order, as "op name". */
  calls: string[];
  hooks: AttemptHooks;
  io: AttemptFs;
  presence: { value: Presence };
  probes: { count: number; before?: ((nodes: readonly { path: string }[]) => void) | undefined };
}

/** A work root created and journaled by the real creation transaction (simulated helper). */
export async function newWorld(prefix: string): Promise<World> {
  const x = world(prefix);
  const r = await x.run();
  assert.equal(r.outcome, 'ready', 'the simulated work root is created and journaled');
  return x;
}

export async function bench(prefix: string, o: { budget?: number; mode?: string; start?: boolean; x?: World; journal?: string } = {}): Promise<Bench> {
  const x = o.x ?? (await newWorld(`at-${prefix}`));
  const host = (p: string): string => x.drive.hostOf(p);
  const answers: Bench['answers'] = new Map();
  const calls: string[] = [];
  const probes: Bench['probes'] = { count: 0 };
  const inner = bindDrive(emulatedProbe({ workRootPath: WORK_ROOT }), x.drive);
  const probe: MetadataProbe = {
    name: 'emulated (attempts)',
    available: true,
    probe: async (files, security) => {
      probes.count++;
      probes.before?.(security?.nodes ?? []);
      const out = await inner.probe(files, security);
      out.security?.paths.forEach((r, k) => {
        const n = security!.nodes[k]!;
        if (r === null || !n.path.toLowerCase().startsWith(`${ATTEMPTS}\\`.toLowerCase())) return;
        if (r.sddl !== null) r.sddl = SDDL_B; // inherited from attempts\, as contract C expects
        Object.assign(r, answers.get(n.path) ?? answers.get(path.win32.basename(n.path)) ?? {});
      });
      return out;
    },
  };
  const io: AttemptFs = {
    lstat: (p) => NATIVE_ATTEMPT_FS.lstat(host(p)),
    readdir: (p) => NATIVE_ATTEMPT_FS.readdir(host(p)),
    mkdir: (p) => (calls.push(`mkdir ${path.win32.basename(p)}`), NATIVE_ATTEMPT_FS.mkdir(host(p))),
    unlink: (p) => (calls.push(`unlink ${path.win32.basename(p)}`), NATIVE_ATTEMPT_FS.unlink(host(p))),
    rmdir: (p) => (calls.push(`rmdir ${path.win32.basename(p)}`), NATIVE_ATTEMPT_FS.rmdir(host(p))),
  };
  const presence: Bench['presence'] = { value: { kind: 'none' } };
  const hooks: AttemptHooks = { probe, workRootIo: x.drive, writerPresence: async () => presence.value, fs: io, processPath: host };
  const journal = o.journal ?? path.join(tempDir('attempts'), 'attempts.jsonl');
  const registry = o.journal !== undefined ? AttemptRegistry.recover(journal).registry : new AttemptRegistry({ journalPath: journal });
  const runId = newRunId(prefix);
  registry.createRun(runId, o.budget ?? 6);
  const folders = new AttemptFolders(inputs(x, registry), hooks);
  const ctx = harness({ registry, containment: cloudContainment({ ...(o.mode !== undefined ? { mode: o.mode } : {}), terminateTimeoutMs: 1_500, readyTimeoutMs: 3_000 }), platform: 'win32', terminateDeps: HOST_INSPECTION, verifyTimeoutMs: 1_500 });
  ctx.isolation = folders;
  if (o.start !== false) assert.equal((await folders.startup()).blocker, null);
  return { x, host, journal, registry, folders, ctx, runId, answers, calls, hooks, io, presence, probes };
}

export function inputs(x: World, registry: AttemptRegistry): AttemptFoldersOptions {
  return { workRoot: WORK_ROOT, platform: 'win32', env: x.w.env, homeDir: x.w.profile, repoRoot: REPO_ROOT, registry };
}

let turn = 0;
export function run(b: Bench, o: Partial<FakeSpecOptions> = {}): Promise<AttemptResult> {
  return runAttempt(winFakeSpec({ scenario: 'work-files', runId: b.runId, turnKey: `turn-${turn++}`, stdinText: 'question', ...o }), b.ctx);
}

/** What a process that starts now would find: the journal as it is on disk, replayed; the same folders. */
export async function restart(b: Bench, journal = b.journal): Promise<Bench> {
  return bench('restart', { x: b.x, journal, start: false });
}

/** Copies the journal, as a crash at this moment would leave it. */
export function snapshot(b: Bench): string {
  const copy = path.join(tempDir('attempts-crash'), 'attempts.jsonl');
  fs.copyFileSync(b.journal, copy);
  return copy;
}

export function attemptNames(b: Bench): string[] {
  return fs.readdirSync(b.host(ATTEMPTS)).sort();
}
export function folderOf(attemptId: string): string {
  return `${ATTEMPTS}\\a-${attemptId}`;
}

/** The entries of one attempt in journal order. */
export function entriesOf(journal: string, attemptId: string): Record<string, unknown>[] {
  return fs
    .readFileSync(journal, 'utf8')
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .filter((e) => e.attemptId === attemptId);
}
export const kinds = (journal: string, attemptId: string): unknown[] => entriesOf(journal, attemptId).map((e) => e.e);

/** The invariants of every attempt, whatever happened (RW-L46, RW-L47). */
export function assertWithheld(b: Bench, r: AttemptResult): void {
  assert.equal(r.accepted, false);
  assert.equal('replyText' in r, false, 'no reply text leaves the harness');
  assert.equal(b.registry.getAttempt(r.attemptId!)!.workdir!.eligibility?.eligible, false);
}
export const attemptsUsed = (b: Bench): number => b.registry.getRun(b.runId)!.attemptsReserved;
