/**
 * The verified work root as attempt folders need it (Assignment 010B;
 * ADR-007 sections 4 to 7 and 9, step 4c).
 *
 * observe() is the only way this module set learns anything through the
 * Windows probe. Every call is one probe run that covers, root to leaf, the
 * work root, the work-root journal's chain and the extra paths asked for, and
 * it answers only when the existing readiness rules give `OK` from the
 * trusted journal (R6) at that moment. There is no cached answer, no default
 * location and no second implementation of those rules.
 *
 * Read-only: nothing here creates, changes or removes anything.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createEnvView } from '../readiness/env-access.ts';
import { buildProbeTree, type FsGuard, type ProbeTarget } from '../readiness/fs-guard.ts';
import { homePath, providersRootLocation } from '../readiness/homes.ts';
import { evaluateJournalEvidence, planJournal } from '../readiness/journal-evidence.ts';
import { createWindowsProbe, type MetadataProbe, NULL_PROBE } from '../readiness/metadata-probe.ts';
import type { EvaluationContext } from '../readiness/sddl.ts';
import { READINESS_PROVIDERS } from '../readiness/types.ts';
import { ATTEMPTS_DIR_NAME, NATIVE_WORK_ROOT_IO, prepareWorkRoot, type ProbeAnswer, type WorkRootIo, workRootGuard } from '../readiness/work-root.ts';
import { ancestorIdentityFromStats, fileIdentityFromStats } from '../workroot/file-identity.ts';
import { type AncestorIdentity, type FileIdentity, identityEquals } from '../workroot/journal-schema.ts';
import type { Presence } from '../workroot/writer-lock.ts';

/** The file-system calls on attempt folders. No recursive, attribute or permission call exists here. */
export interface AttemptFs {
  /** Never follows a link. */
  lstat(p: string): fs.BigIntStats;
  readdir(p: string): string[];
  /** Exclusive: fails when the name exists. */
  mkdir(p: string): void;
  unlink(p: string): void;
  rmdir(p: string): void;
}

export const NATIVE_ATTEMPT_FS: AttemptFs = {
  lstat: (p) => fs.lstatSync(p, { bigint: true }),
  readdir: (p) => fs.readdirSync(p),
  mkdir: (p) => fs.mkdirSync(p),
  unlink: (p) => fs.unlinkSync(p),
  rmdir: (p) => fs.rmdirSync(p),
};

export interface AttemptRootInputs {
  /** The configured work root. There is no default. */
  workRoot: string;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  repoRoot: string;
}

/** Test only: confined fixtures replace the operating-system parts. Production never supplies any of these. */
export interface AttemptHooks {
  probe?: MetadataProbe;
  workRootIo?: WorkRootIo;
  writerPresence?: () => Promise<Presence>;
  fs?: AttemptFs;
  /** The path a process can use for a fixture folder. */
  processPath?: (p: string) => string;
}

/** One folder of the chain down to attempts\, with the identity it had when it was verified. */
interface ChainLink {
  path: string;
  same: (now: FileIdentity, ancestor: AncestorIdentity) => boolean;
}

export interface VerifiedRoot {
  rootId: string;
  attemptsDir: string;
  attemptsIdentity: FileIdentity;
  chain: readonly ChainLink[];
  /** Covers the extra targets of this observation. */
  guard: FsGuard;
  ctx: EvaluationContext;
}

export type RootObservation = ({ ok: true } & VerifiedRoot) | { ok: false; reason: string };

/** The probe accepts 128 nodes and gets them in one environment variable (32,767 characters on Windows). */
const MAX_NODES = 128;
const MAX_REQUEST_CHARS = 24_000;

export const errorCode = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? 'error';

/** The identity of a plain folder now, or null. */
export function folderIdentity(io: Pick<AttemptFs, 'lstat'>, p: string): FileIdentity | null {
  try {
    const st = io.lstat(p);
    return st.isDirectory() && !st.isSymbolicLink() ? fileIdentityFromStats(st) : null;
  } catch {
    return null;
  }
}

/** Synchronous: every folder down to attempts\ is still the object that was verified. */
export function chainUnchanged(io: Pick<AttemptFs, 'lstat'>, root: VerifiedRoot): boolean {
  return root.chain.every((c) => {
    try {
      const st = io.lstat(c.path);
      return st.isDirectory() && !st.isSymbolicLink() && c.same(fileIdentityFromStats(st), ancestorIdentityFromStats(st));
    } catch {
      return false;
    }
  });
}

export class AttemptRoot {
  readonly attemptsDir: string;
  readonly #i: AttemptRootInputs;
  readonly #h: AttemptHooks;
  readonly #probe: MetadataProbe;

  constructor(i: AttemptRootInputs, h: AttemptHooks) {
    this.#i = i;
    this.#h = h;
    this.attemptsDir = path.win32.join(i.workRoot, ATTEMPTS_DIR_NAME);
    const systemRoot = createEnvView(i.env, i.platform).get('SYSTEMROOT');
    this.#probe = h.probe ?? (i.platform === 'win32' && systemRoot !== undefined ? createWindowsProbe({ systemRoot, parentEnv: i.env }) : NULL_PROBE);
  }

  /** The work root's own probe targets, or null when the configuration is refused. */
  #plan() {
    const { platform, env, homeDir, repoRoot, workRoot } = this.#i;
    const view = createEnvView(env, platform);
    const providers = providersRootLocation({ platform, env: view, homeDir, repoRoot }).root;
    const prepared = prepareWorkRoot({
      platform,
      env: view,
      profileDir: view.get('USERPROFILE') ?? homeDir,
      repoRoot,
      providersRoot: providers,
      homePaths: providers === null ? [] : READINESS_PROVIDERS.map((p) => homePath(providers, p)),
      configured: workRoot,
      ...(this.#h.workRootIo !== undefined ? { io: this.#h.workRootIo } : {}),
    });
    if (prepared.needs === null) return null;
    const journal = planJournal(platform, view, homeDir);
    return { prepared, journal, targets: [...prepared.needs.targets, ...journal.targets], volumeRoot: prepared.needs.volumeRoot };
  }

  /** How many of these paths, from the start, fit into one observation (at least one when any fits). */
  fits(paths: readonly string[]): number {
    const own = this.#plan()?.targets ?? [];
    const size = (n: number): boolean => {
      const nodes = buildProbeTree([...own, ...paths.slice(0, n).map((p) => target(p, false))]);
      return nodes.length <= MAX_NODES && JSON.stringify(nodes).length <= MAX_REQUEST_CHARS;
    };
    let lo = 0;
    let hi = Math.min(paths.length, MAX_NODES);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (size(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** One fresh observation. `folders` also get their access list read; `entries` only their attributes. */
  async observe(folders: readonly string[] = [], entries: readonly string[] = []): Promise<RootObservation> {
    const no = (reason: string): RootObservation => ({ ok: false, reason });
    if (this.#i.platform !== 'win32') return no('work-root-not-windows');
    const plan = this.#plan();
    if (plan === null) return no('work-root-invalid');
    if (!this.#probe.available) return no('work-root-probe-unavailable');
    const nodes = buildProbeTree([...plan.targets, ...folders.map((p) => target(p, true)), ...entries.map((p) => target(p, false))]);
    const probed = await this.#probe.probe([], { nodes, volumeRoot: plan.volumeRoot });
    const answer: ProbeAnswer = { nodes, result: probed.security ?? null };
    if (answer.result === null) return no('work-root-probe-failed');
    const e = await evaluateJournalEvidence({ platform: 'win32', plan: plan.journal, prepared: plan.prepared, answer, configured: this.#i.workRoot, ...(this.#h.writerPresence !== undefined ? { writerPresence: this.#h.writerPresence } : {}) });
    if (e.workRoot.status !== 'OK' || e.workRoot.ownershipEvidence !== 'journal') return no(`work-root-${e.workRoot.status.toLowerCase().replaceAll('_', '-')}`);
    const disk = e.outcome.journal?.disk;
    if (disk?.path !== 'present' || disk.marker.state !== 'complete' || disk.attempts.state !== 'present') return no('work-root-uncertain');
    const rootIdentity = disk.identity;
    const attemptsIdentity = disk.attempts.identity;
    const above: string[] = [];
    for (let p = path.win32.dirname(this.#i.workRoot); ; p = path.win32.dirname(p)) {
      above.unshift(p);
      if (p === path.win32.dirname(p)) break;
    }
    if (above.length !== disk.ancestors.length) return no('work-root-uncertain');
    const io = this.#h.workRootIo ?? NATIVE_WORK_ROOT_IO;
    return {
      ok: true,
      rootId: disk.marker.rootId,
      attemptsDir: this.attemptsDir,
      attemptsIdentity,
      chain: [
        ...above.map((p, k): ChainLink => ({ path: p, same: (_n, a) => a.volumeSerial === disk.ancestors[k]!.volumeSerial && a.fileId === disk.ancestors[k]!.fileId })),
        { path: this.#i.workRoot, same: (n) => identityEquals(n, rootIdentity) },
        { path: this.attemptsDir, same: (n) => identityEquals(n, attemptsIdentity) },
      ],
      guard: workRootGuard('win32', io, answer),
      ctx: { token: answer.result.token },
    };
  }
}

function target(p: string, acl: boolean): ProbeTarget {
  return { path: p, api: path.win32, caseInsensitive: true, acl: acl ? 'leaf' : 'none' };
}
