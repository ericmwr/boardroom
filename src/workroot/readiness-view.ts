/**
 * S3.1 consistent readiness view G1 to G6 as pure logic over injected
 * observations (Assignment 005B.3B; proposal section 25; Architect
 * clarification A-022-02).
 *
 * Readiness never takes the writer lock, never waits beyond its bounded
 * checks and never writes. In 005B.3B this is a function over an injected
 * observer only; wiring it into the production readiness tool and report
 * is 005B.3D.
 *
 *   G1 writer presence 1: active or busy -> UNCERTAIN
 *   G2 journal generation (dev, ino, size, mtimeNs)
 *   G3 read the whole journal (after contract J); bytes must equal G2's size
 *   G4 inspect the work root
 *   G5 writer presence 2: active or busy -> UNCERTAIN
 *   G6 generation again; must equal G2 exactly
 * A difference at G3 or G6 repeats G1 to G6 once; a second difference is
 * UNCERTAIN ("journal changed during inspection").
 *
 * What the generation check does NOT do (A-022-02): it detects only
 * changes to the journal. A disk change that is not followed by an append
 * (a resumed C5 marker write or C6 mkdir that crashes before its record,
 * or anything not done by Boardroom) leaves the generation unchanged.
 * For interleavings with Boardroom's own writer, such a view is still
 * never OK, for a structural reason rather than because of the
 * generation: OK needs the journal read at G3 to end in workroot-ready,
 * every Boardroom disk change for a root happens before its ready record,
 * and no Boardroom operation changes a root after its ready record. So a
 * G3 journal that ends in ready is matched against a disk that Boardroom
 * no longer changes, and a G3 journal that does not end in ready cannot
 * give OK, whatever G4 sees. This is not a claim about changes made by
 * other processes: they are seen only to the extent G4 inspects them, and
 * a change after G4 is not seen at all (limitation accepted by the
 * Architect, F-3B-1; 005B.3B.1).
 */
import { analyzeJournal, type ContractJEvidence } from './journal.ts';
import { type Classification, classifyPath, type DiskObservation, type ProcessOracle, selectPath, type WorkRootStatus, type ReadinessEffect } from './replay.ts';
import type { Presence } from './writer-lock.ts';

/**
 * 'not-observed' (005B.3D): the journal is not read in this run because its
 * chain does not hold contract J (or the journal is absent); no journal
 * content is used, so there is no generation to compare. It equals only
 * itself.
 */
export type Generation = { kind: 'present'; dev: string; ino: string; size: number; mtimeNs: string } | { kind: 'absent' } | { kind: 'not-observed' } | { kind: 'error'; code: string };
export type JournalRead = { kind: 'bytes'; bytes: Uint8Array } | { kind: 'absent' } | { kind: 'error'; code: string };

export interface ReadinessObserver {
  writerPresence(): Promise<Presence>;
  generation(): Promise<Generation>;
  contractJ(): Promise<ContractJEvidence>;
  readJournal(): Promise<JournalRead>;
  inspect(): Promise<DiskObservation>;
}

export type ViewReason =
  | 'consistent'
  | 'writer-active'
  | 'synchronization-error'
  | 'metadata-error'
  | 'read-failed'
  | 'inspection-error'
  | 'journal-changed-during-inspection'
  | 'elevated-token';

export interface ReadinessView {
  status: WorkRootStatus;
  readiness: ReadinessEffect;
  reason: ViewReason;
  rounds: number;
  /** The classification of a consistent view (null when the view is UNCERTAIN before classification). */
  classification: Classification | null;
}

const uncertain = (reason: ViewReason, rounds: number): ReadinessView => ({ status: 'UNCERTAIN', readiness: 'PREREQUISITES_MISSING', reason, rounds, classification: null });

function sameGeneration(a: Generation, b: Generation): boolean {
  if (a.kind === 'absent' && b.kind === 'absent') return true;
  if (a.kind === 'not-observed' && b.kind === 'not-observed') return true;
  if (a.kind === 'present' && b.kind === 'present') return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs;
  return false;
}

/** Presence answers other than none, active (connected) or busy are synchronization errors. */
function presence(p: Presence | unknown): 'none' | 'active' | 'error' {
  if (p === null || typeof p !== 'object') return 'error';
  const k = (p as { kind?: unknown }).kind;
  if (k === 'none') return 'none';
  if (k === 'active' || k === 'busy') return 'active';
  return 'error';
}

async function safe<T>(f: () => Promise<T>): Promise<{ ok: true; v: T } | { ok: false }> {
  try {
    return { ok: true, v: await f() };
  } catch {
    return { ok: false };
  }
}

export async function readinessView(
  o: ReadinessObserver,
  ctx: { pathDigest: string; currentUserSidDigest: string; now: Date; tokenElevated: boolean | 'unknown'; oracle: ProcessOracle },
): Promise<ReadinessView> {
  for (let round = 1; round <= 2; round++) {
    // G1
    const p1 = await safe(() => o.writerPresence());
    const s1 = p1.ok ? presence(p1.v) : 'error';
    if (s1 === 'active') return uncertain('writer-active', round);
    if (s1 === 'error') return uncertain('synchronization-error', round);
    // G2
    const g1 = await safe(() => o.generation());
    if (!g1.ok || g1.v.kind === 'error') return uncertain('metadata-error', round);
    // G3 (contract J first; without it the journal is not read)
    const j = await safe(() => o.contractJ());
    if (!j.ok) return uncertain('metadata-error', round);
    let bytes: Uint8Array | null = null;
    let consistent = true;
    if (j.v.status === 'holds') {
      const r = await safe(() => o.readJournal());
      if (!r.ok || r.v.kind === 'error') return uncertain('read-failed', round);
      if (r.v.kind === 'bytes') bytes = r.v.bytes;
      const readSize = bytes === null ? null : bytes.length;
      const genSize = g1.v.kind === 'present' ? g1.v.size : null;
      if (readSize !== genSize) consistent = false;
    }
    // G4
    const disk = await safe(() => o.inspect());
    if (!disk.ok) return uncertain('inspection-error', round);
    // G5
    const p2 = await safe(() => o.writerPresence());
    const s2 = p2.ok ? presence(p2.v) : 'error';
    if (s2 === 'active') return uncertain('writer-active', round);
    if (s2 === 'error') return uncertain('synchronization-error', round);
    // G6
    const g2 = await safe(() => o.generation());
    if (!g2.ok || g2.v.kind === 'error') return uncertain('metadata-error', round);
    if (!sameGeneration(g1.v, g2.v)) consistent = false;
    if (!consistent) continue;

    const analysis = analyzeJournal({ contractJ: j.v, bytes, currentUserSidDigest: ctx.currentUserSidDigest, now: ctx.now });
    const classification = await classifyPath(selectPath(analysis, ctx.pathDigest), disk.v, ctx.oracle);
    if (classification.status === 'OK' && ctx.tokenElevated !== false) return { ...uncertain('elevated-token', round), classification };
    return { status: classification.status, readiness: classification.readiness, reason: 'consistent', rounds: round, classification };
  }
  return uncertain('journal-changed-during-inspection', 2);
}
