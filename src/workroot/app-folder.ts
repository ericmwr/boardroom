/**
 * The private Boardroom folder (Assignment 009B; owner decision S4-2): the
 * production bootstrap of the journal store.
 *
 * %LOCALAPPDATA% may let other principals read what is created in it, so an
 * ordinary mkdir of Boardroom\ would inherit those rights. The folder is
 * therefore created by the pinned production helper, which gives it contract
 * A (owner current user; protected; exactly three explicit, inheritable
 * entries) in the creation call itself. Everything Boardroom later creates
 * below it by ordinary means then inherits a private access list.
 *
 * Order, always under the writer lock (the transaction calls it after T1):
 *   1. fresh observation: contract J holds and Boardroom\ is absent;
 *   2. the identity of every folder from the drive root to %LOCALAPPDATA%
 *      is recorded and bound into the helper's authorization frame;
 *   3. the helper runs once; its result counts only after the observed exit
 *      and clean completion of both output streams, without contradiction;
 *   4. a second fresh observation must show the same folder: its identity,
 *      unchanged ancestors, contract A read by the probe, contract J, and
 *      no entries. Only then may anything be created inside it.
 *
 * An existing Boardroom\ is relied on only with contract A: private access
 * alone is not enough, because children inherit only what is inheritable.
 * state\ must hold exactly the inherited form of contract A (contract C),
 * the journal is private (contract J), each verified on its own.
 *
 * Every failure throws an AppFolderError and stops the transaction. Nothing
 * is adopted, repaired, retried or removed, and no permission is changed.
 */
import type { FsGuard } from '../readiness/fs-guard.ts';
import type { JournalChainObservation } from '../readiness/journal-evidence.ts';
import { evaluateContractA, evaluateInheritedContract, type TokenInfo } from '../readiness/sddl.ts';
import { ancestorIdentityFromStats, fileIdentityFromStats } from './file-identity.ts';
import { authorizationFrame, awaitExit, createdContradiction, type HelperLauncher, type HelperResult, parseReady, parseResult, READY_TIMEOUT_MS, RESULT_TIMEOUT_MS, STREAM_COMPLETION_MS } from './helper-protocol.ts';
import type { JournalBootstrap } from './journal-file.ts';
import type { JournalLocation } from './journal-location.ts';
import { type AncestorIdentity, ancestorsEqual, identityEquals } from './journal-schema.ts';
import type fs from 'node:fs';

/** Read-only metadata access; called only on folders that passed both reparse detections. */
export interface AppFolderIo {
  bigLstat(p: string): fs.BigIntStats;
  readdir(p: string): string[];
}

export type AppFolderErrorCode =
  | 'chain-not-observed'
  | 'contract-j-not-holding'
  | 'app-folder-exists'
  | 'app-folder-missing'
  | 'app-folder-not-private-inheriting'
  | 'app-folder-ancestors-unavailable'
  | 'app-folder-helper-unavailable'
  | 'app-folder-helper-protocol'
  | 'app-folder-helper-exit-unobserved'
  | 'app-folder-helper-refused'
  | 'app-folder-created-unverified'
  | 'app-folder-identity-differs'
  | 'app-folder-ancestor-differs'
  | 'app-folder-not-empty'
  | 'state-folder-not-inheriting'
  | 'journal-missing';

export class AppFolderError extends Error {
  readonly code: AppFolderErrorCode;
  constructor(code: AppFolderErrorCode, detail: string | null = null) {
    super(`Boardroom folder: ${code}${detail === null ? '' : ` (${detail})`}`);
    this.code = code;
  }
}

/** What one observation says about Boardroom's own folder or its state folder. */
export type OwnFolderForm = 'absent' | 'meets-contract' | 'refused' | 'not-established';

/** Boardroom\ needs contract A; state\ needs its inherited form. Pure over one observation. */
export function ownFolderForms(loc: JournalLocation, guard: FsGuard, token: TokenInfo | null): { app: OwnFolderForm; state: OwnFolderForm } {
  const form = (p: string, contract: 'A' | 'C'): OwnFolderForm => {
    const v = guard.dir(p);
    if (v.state === 'absent') return 'absent';
    if (v.state === 'link' || v.state === 'reparse-point' || v.state === 'not-a-directory') return 'refused';
    if (v.state !== 'directory') return 'not-established';
    const sddl = v.probe?.sddl ?? null;
    const r = contract === 'A' ? evaluateContractA(sddl, { token }) : evaluateInheritedContract('C', sddl, { token });
    return r.outcome === 'MET' ? 'meets-contract' : r.outcome === 'NOT_MET' ? 'refused' : 'not-established';
  };
  const app = form(loc.folders[0]!, 'A');
  return { app, state: app === 'absent' ? 'absent' : form(loc.folders[1]!, 'C') };
}

/** Identities from the drive root to %LOCALAPPDATA%; every folder must have passed both detections in `guard`. */
function ancestorIdentities(loc: JournalLocation, guard: FsGuard, io: AppFolderIo): AncestorIdentity[] {
  const out: AncestorIdentity[] = [];
  for (const c of loc.chain.filter((x) => x.role !== 'private')) {
    if (guard.dir(c.path).state !== 'directory') throw new AppFolderError('app-folder-ancestors-unavailable');
    let st: fs.BigIntStats;
    try {
      st = io.bigLstat(c.path);
    } catch {
      throw new AppFolderError('app-folder-ancestors-unavailable');
    }
    if (st.isSymbolicLink() || !st.isDirectory()) throw new AppFolderError('app-folder-ancestors-unavailable');
    out.push(ancestorIdentityFromStats(st));
  }
  return out;
}

/** One helper run under protocol 2, accepted only by the rules of the creation routine (creation.ts, C2). */
async function runHelper(launcher: HelperLauncher, frame: string): Promise<Extract<HelperResult, { outcome: 'created' }>> {
  const session = await launcher.spawn();
  const line = await session.readLine(READY_TIMEOUT_MS);
  const ready = line.kind === 'line' ? parseReady(line.text) : null;
  const authorized = ready !== null && session.spawnedPid !== null && ready.pid === session.spawnedPid && (await session.sendGo(frame)).kind === 'sent';
  if (!authorized) {
    await session.closeInput(); // without a complete frame the helper exits without creating
    if ((await awaitExit(session)) === null) throw new AppFolderError('app-folder-helper-exit-unobserved');
    throw new AppFolderError('app-folder-helper-protocol', 'not authorized');
  }
  const answer = await session.readLine(RESULT_TIMEOUT_MS);
  const result = answer.kind === 'line' ? parseResult(answer.text) : null;
  const exit = await awaitExit(session);
  if (exit === null) throw new AppFolderError('app-folder-helper-exit-unobserved');
  if (result === null || exit !== 0) throw new AppFolderError('app-folder-helper-protocol', `exit ${exit}`);
  if ((await session.completion(STREAM_COMPLETION_MS)).kind !== 'clean') throw new AppFolderError('app-folder-helper-protocol', 'output');
  if (result.outcome === 'refused') throw new AppFolderError('app-folder-helper-refused', result.reason);
  if (result.outcome !== 'created' || result.verify !== 'ok') throw new AppFolderError('app-folder-created-unverified');
  if (createdContradiction(ready, result) !== null) throw new AppFolderError('app-folder-helper-protocol', 'contradictory evidence');
  return result;
}

export interface AppFolderDeps {
  location: JournalLocation;
  /** One fresh probe run and guard over the journal chain (observeJournalChain). */
  observe: () => Promise<JournalChainObservation | null>;
  io: AppFolderIo;
  /** The verified production helper for exactly Boardroom\; null when it could not be verified. */
  launcher: HelperLauncher | null;
}

export function createAppFolderBootstrap(d: AppFolderDeps): JournalBootstrap {
  const app = d.location.folders[0]!;
  const fresh = async (): Promise<JournalChainObservation> => {
    const o = await d.observe();
    if (o === null) throw new AppFolderError('chain-not-observed');
    if (o.verdict.evidence.status !== 'holds') throw new AppFolderError('contract-j-not-holding', o.verdict.evidence.reason);
    return o;
  };
  return {
    async createApplicationFolder(): Promise<void> {
      const before = await fresh();
      if (before.guard.dir(app).state !== 'absent') throw new AppFolderError('app-folder-exists');
      if (d.launcher === null) throw new AppFolderError('app-folder-helper-unavailable');
      const authorized = ancestorIdentities(d.location, before.guard, d.io);
      const frame = authorizationFrame(authorized);
      if (frame === null) throw new AppFolderError('app-folder-ancestors-unavailable');
      const created = await runHelper(d.launcher, frame);

      const after = await fresh();
      if (after.guard.dir(app).state !== 'directory') throw new AppFolderError('app-folder-missing');
      if (!identityEquals(fileIdentityFromStats(d.io.bigLstat(app)), created.identity)) throw new AppFolderError('app-folder-identity-differs');
      if (!ancestorsEqual(created.ancestorIdentities, authorized) || !ancestorsEqual(ancestorIdentities(d.location, after.guard, d.io), authorized)) throw new AppFolderError('app-folder-ancestor-differs');
      if (evaluateContractA(created.sddl, { token: after.token }).outcome !== 'MET' || ownFolderForms(d.location, after.guard, after.token).app !== 'meets-contract') throw new AppFolderError('app-folder-not-private-inheriting');
      if (d.io.readdir(app).length !== 0) throw new AppFolderError('app-folder-not-empty');
    },
    async verify(stage): Promise<void> {
      const o = await fresh();
      const forms = ownFolderForms(d.location, o.guard, o.token);
      if (forms.app === 'absent') throw new AppFolderError('app-folder-missing');
      if (forms.app !== 'meets-contract') throw new AppFolderError('app-folder-not-private-inheriting');
      if (stage === 'application-folder') return;
      if (forms.state !== 'meets-contract') throw new AppFolderError('state-folder-not-inheriting');
      if (stage === 'journal' && o.verdict.file !== 'present') throw new AppFolderError('journal-missing');
    },
  };
}
