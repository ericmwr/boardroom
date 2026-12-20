/**
 * S3.3 creation integration (Assignment 005B.3D; proposal sections 5, 8,
 * 10, 21 to 27): the WorkRootPorts the S3.1 orchestrator
 * (runWorkRootTransaction) needs, built from the real parts:
 *
 *   store    FileJournalStore (journal-file.ts) at an injected location,
 *            contract J from the single probe (journal-evidence.ts);
 *   lock     the writer lock (named pipe on Windows; injected in tests);
 *   helper   the S3.2 wrapper (helper-native.ts, protocol 2), whose
 *            production launcher re-verifies the pinned binary before every
 *            start; tests inject the spawn function, so the cloud never
 *            starts a Windows binary;
 *   observe  every observation (session, C0, resume, disk, C4) from a fresh
 *            run of the S2 validator with its own probe run (A-019 order,
 *            fail closed), never from earlier results;
 *   write    the marker (exclusive create, flush, read back) and attempts\
 *            (non-recursive mkdir), through an injected file-system port.
 *
 * Nothing here is reachable from a command: no CLI option, no --init path,
 * no readiness call builds these ports (S3.3 has no user-facing creation;
 * S4 and S3.5 are separate authorizations). The integration is exercised
 * only by the cloud tests with simulated Windows observations and a
 * simulated helper process (s18).
 */
import fs from 'node:fs';
import { buildProbeTree } from '../readiness/fs-guard.ts';
import type { EnvView } from '../readiness/env-access.ts';
import type { MetadataProbe } from '../readiness/metadata-probe.ts';
import { evaluateContractA } from '../readiness/sddl.ts';
import { ATTEMPTS_DIR_NAME, lexicalCheck, prepareWorkRoot, type ProbeAnswer, WORK_ROOT_MARKER_FILE, type WorkRootIo, type WorkRootOutcome, workRootPathDigest } from '../readiness/work-root.ts';
import type { AttemptsCreate, C0Observation, C4Observation, JournalStore, MarkerWrite, MutationPreflight, ResumePreflight, SessionObservation, WorkRootPorts } from './creation.ts';
import { ancestorIdentityFromStats, fileIdentityFromStats } from './file-identity.ts';
import type { HelperLauncher } from './helper-protocol.ts';
import { analyzeJournal } from './journal.ts';
import { type AncestorIdentity, sha256Hex } from './journal-schema.ts';
import { type DiskObservation, type PathSelection, type ProcessOracle, selectPath } from './replay.ts';
import type { LockProvider } from './writer-lock.ts';

/** The marker Boardroom writes at C5 (S2 marker format, validated strictly by readiness). */
export function workRootMarkerBytes(rootId: string): Buffer {
  return Buffer.from(`${JSON.stringify({ schema: 'boardroom-work-root', version: 1, rootId, createdBy: 'Boardroom work-root writer (S3)', note: 'Created by Boardroom. Do not edit; Boardroom never adopts or repairs this folder.' })}\n`, 'utf8');
}

/** The two writes Boardroom makes inside a work root it created (C5, C6). */
export interface WorkRootWriteIo {
  /** Non-recursive mkdir; throws EEXIST when the name exists. */
  mkdirExclusive(p: string): void;
  /** Exclusive create (wx), complete write, flush, close; throws EEXIST when the name exists. */
  createExclusiveFile(p: string, bytes: Uint8Array): void;
  /** Reads at most max bytes of a regular file (no link followed), or null. */
  readBack(p: string, max: number): Uint8Array | null;
}

export const NODE_WORK_ROOT_WRITE_IO: WorkRootWriteIo = {
  mkdirExclusive: (p) => fs.mkdirSync(p),
  createExclusiveFile: (p, bytes) => {
    const fd = fs.openSync(p, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
    try {
      let off = 0;
      while (off < bytes.length) off += fs.writeSync(fd, bytes, off, bytes.length - off);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  },
  readBack: (p, max) => {
    let fd: number | null = null;
    try {
      fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
      const st = fs.fstatSync(fd);
      if (!st.isFile() || st.size > max) return null;
      const buf = Buffer.alloc(st.size);
      let off = 0;
      while (off < buf.length) {
        const n = fs.readSync(fd, buf, off, buf.length - off, off);
        if (n === 0) return null;
        off += n;
      }
      return buf;
    } catch {
      return null;
    } finally {
      if (fd !== null) fs.closeSync(fd);
    }
  },
};

export interface IntegrationDeps {
  /** The configured work root (drive-letter path; validated again by every observation). */
  workRoot: string;
  /** S2 inputs (separation rules): the same values readiness uses. */
  env: EnvView;
  profileDir: string;
  repoRoot: string;
  providersRoot: string | null;
  homePaths: string[];
  /** The read-only probe (PowerShell on Windows; the emulated probe in tests). */
  probe: MetadataProbe;
  /** Read-only file-system access of the S2 validator; must provide bigStat and openReadBytes. */
  io: WorkRootIo;
  write: WorkRootWriteIo;
  store: JournalStore;
  lock: LockProvider;
  helper: HelperLauncher;
  /** C0's helper facts from the launcher's own verification (c0HelperObservation). */
  helperC0: { helper: C0Observation['helper']; helperSha256Prefix: string };
  /** Positive helper termination (S3-W30): injected; the default knows nothing (fail closed). */
  oracle?: ProcessOracle;
  /** The configured user (SHA-256 of the token user SID the writer was started for). */
  currentUserSidDigest: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  newRootId: () => string;
}

const UNKNOWN_ORACLE: ProcessOracle = { query: async () => ({ kind: 'error', code: 'no-process-oracle' }) };

const VOLUME: Readonly<Record<string, MutationPreflight['volume']>> = { fat: 'fat', fat32: 'fat', exfat: 'exfat', refs: 'refs' };

function volumeOf(o: WorkRootOutcome): MutationPreflight['volume'] {
  const v = o.report.volume;
  if (v.basis !== 'probe' || v.driveType === null || v.driveFormat === null) return 'unknown';
  if (v.driveType === 'Removable') return 'removable';
  if (v.driveType === 'Network') return 'network';
  if (v.driveType === 'Ram') return 'ram-disk';
  if (v.driveType !== 'Fixed') return 'unknown';
  if (v.driveFormat === 'NTFS') return 'ntfs-fixed';
  return VOLUME[v.driveFormat.toLowerCase()] ?? 'unknown';
}

/** Builds the orchestrator's ports. Every observation re-runs the S2 validation and the probe. */
export function buildWorkRootPorts(d: IntegrationDeps): WorkRootPorts {
  const lex = lexicalCheck(d.workRoot, 'win32');
  if (!lex.ok) throw new Error('the work root is not lexically valid');
  const pathDigest = workRootPathDigest(d.workRoot, 'win32');
  if (pathDigest === null) throw new Error('the work root has no canonical form');
  const ancestorsChain = lex.chain.slice(0, -1);
  const now = d.now ?? (() => new Date());

  /** One fresh observation: S2 validation, one probe run root to leaf, then Node through the guard. */
  const observe = async (selection: PathSelection = { kind: 'none', refused: 0, dangling: [] }): Promise<{ o: WorkRootOutcome; answer: ProbeAnswer | null }> => {
    const prepared = prepareWorkRoot({ platform: 'win32', env: d.env, profileDir: d.profileDir, repoRoot: d.repoRoot, providersRoot: d.providersRoot, homePaths: d.homePaths, configured: d.workRoot, io: d.io });
    if (prepared.needs === null) return { o: prepared.finish(null, { selection }), answer: null };
    const nodes = buildProbeTree(prepared.needs.targets);
    const out = d.probe.available ? await d.probe.probe([], { nodes, volumeRoot: prepared.needs.volumeRoot }) : null;
    const answer: ProbeAnswer = { nodes, result: out?.security ?? null };
    return { o: prepared.finish(answer, { selection }), answer };
  };
  const tokenOf = (answer: ProbeAnswer | null) => answer?.result?.token ?? null;
  const session = (answer: ProbeAnswer | null): SessionObservation => {
    const t = tokenOf(answer);
    return { tokenElevated: t === null ? 'unknown' : t.elevated, userSidDigest: t === null ? 'unknown' : sha256Hex(t.userSid) };
  };
  const ancestorIdentities = (o: WorkRootOutcome): AncestorIdentity[] => {
    // Only after both detections cleared the chain (V7 PASS); identities are then Node's lstat of each component.
    if (o.report.rules.find((r) => r.id === 'V7')?.result !== 'PASS' || d.io.bigStat === undefined) return [];
    const out: AncestorIdentity[] = [];
    for (const a of ancestorsChain) {
      const st = d.io.bigStat(a);
      if (st === null || st.isSymbolicLink() || !st.isDirectory()) return [];
      out.push(ancestorIdentityFromStats(st));
    }
    return out;
  };
  const preflight = (o: WorkRootOutcome, answer: ProbeAnswer | null): MutationPreflight => {
    const rules = o.report.rules;
    // Fail closed: any of V1 to V9 that is not PASS (or not applicable) stops the mutation, as does any G9 doubt.
    const bad = rules.find((r) => /^V[1-9]$/.test(r.id) && r.result !== 'PASS' && r.result !== 'NOT_APPLICABLE');
    const g9 = o.report.ancestors.some((a) => a.rights !== 'PASS');
    const chain: MutationPreflight['chain'] = bad !== undefined ? { failed: bad.id as Extract<MutationPreflight['chain'], { failed: unknown }>['failed'] } : g9 || o.journal?.rulesInvalid === true ? { failed: 'G9' } : 'pass';
    const owners = o.journal?.ancestorOwners ?? 'not-evaluated';
    const rights = o.report.ancestors.length === 0 ? 'unknown' : o.report.ancestors.some((a) => a.rights === 'FAIL') ? 'unsafe' : o.report.ancestors.every((a) => a.rights === 'PASS') ? 'safe' : 'unknown';
    const v5 = rules.find((r) => r.id === 'V5')?.result;
    return {
      ...session(answer),
      chain,
      ancestorOwners: owners === 'not-evaluated' ? 'unknown' : owners,
      parentRights: rights,
      separation: v5 === 'PASS' ? 'pass' : v5 === 'FAIL' ? 'fail' : 'unknown',
      volume: volumeOf(o),
      ancestorIdentities: ancestorIdentities(o),
    };
  };
  const target = (o: WorkRootOutcome): C0Observation['target'] => (o.report.exists === true ? 'exists' : o.report.exists === false ? 'absent' : 'uncertain');

  return {
    store: d.store,
    lock: d.lock,
    sleep: d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    now,
    newRootId: d.newRootId,
    currentUserSidDigest: d.currentUserSidDigest,
    oracle: d.oracle ?? UNKNOWN_ORACLE,
    helper: d.helper,
    observeSession: async () => session((await observe()).answer),
    observeC0: async (): Promise<C0Observation> => {
      const { o, answer } = await observe();
      return { ...preflight(o, answer), target: target(o), ...d.helperC0 };
    },
    observeResume: async (): Promise<ResumePreflight> => {
      const { o, answer } = await observe();
      return { ...preflight(o, answer), target: target(o) };
    },
    observeDisk: async (): Promise<DiskObservation> => {
      // The writer holds the lock: the journal it just replayed is the one read here.
      const evidence = await d.store.contractJ();
      const bytes = evidence.status === 'holds' ? await d.store.read() : null;
      const analysis = analyzeJournal({ contractJ: evidence, bytes, currentUserSidDigest: d.currentUserSidDigest, now: now() });
      const { o } = await observe(selectPath(analysis, pathDigest));
      return o.journal?.disk ?? { path: 'uncertain', reason: 'not observed' };
    },
    verify: async ({ helperSddl }): Promise<C4Observation> => {
      const { o, answer } = await observe();
      const token = tokenOf(answer);
      const own = d.io.bigStat?.(d.workRoot) ?? null;
      let entries = 0;
      try {
        entries = d.io.readdir(d.workRoot).length;
      } catch {
        entries = -1;
      }
      const probeA = o.report.contractA?.outcome;
      return {
        identity: own === null || own.isSymbolicLink() || !own.isDirectory() ? null : fileIdentityFromStats(own),
        ancestors: ancestorIdentities(o),
        contractAHelper: token !== null && evaluateContractA(helperSddl, { token }).outcome === 'MET' ? 'pass' : 'fail',
        contractAProbe: probeA === 'MET' ? 'pass' : probeA === 'NOT_MET' ? 'fail' : 'unknown',
        entries,
      };
    },
    writeMarker: async (rootId): Promise<MarkerWrite> => {
      const p = `${d.workRoot}\\${WORK_ROOT_MARKER_FILE}`;
      const bytes = workRootMarkerBytes(rootId);
      try {
        d.write.createExclusiveFile(p, bytes);
      } catch (e) {
        return { ok: false, reason: (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'write-failed' };
      }
      const back = d.write.readBack(p, 4096);
      if (back === null || !Buffer.from(back).equals(bytes)) return { ok: false, reason: 'readback-mismatch' };
      const st = d.io.bigStat?.(p) ?? null;
      if (st === null || !st.isFile()) return { ok: false, reason: 'readback-mismatch' };
      return { ok: true, identity: fileIdentityFromStats(st), digest: sha256Hex(bytes), size: bytes.length };
    },
    createAttempts: async (): Promise<AttemptsCreate> => {
      const p = `${d.workRoot}\\${ATTEMPTS_DIR_NAME}`;
      try {
        d.write.mkdirExclusive(p);
      } catch (e) {
        return { ok: false, reason: (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'mkdir-failed' };
      }
      const { o } = await observe();
      const st = d.io.bigStat?.(p) ?? null;
      if (st === null || !st.isDirectory() || st.isSymbolicLink()) return { ok: false, reason: 'mkdir-failed' };
      if (o.report.attempts.contract?.outcome !== 'MET') return { ok: false, reason: 'contract-b-failed' };
      return { ok: true, identity: fileIdentityFromStats(st), contractB: 'pass' };
    },
  };
}
