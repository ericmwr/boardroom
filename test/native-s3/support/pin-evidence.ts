/**
 * S3-W16 evidence rule (Assignment 008D): when does a refused rename prove
 * that a pinned ancestor cannot be renamed (N7)?
 *
 * Pure. The case supplies what it observed; nothing here waits or reads a
 * clock, and elapsed time is never evidence. The proof that the pins were
 * held during the whole attempt is the order of three observations:
 *
 *   1. the helper wrote its `pinned` line (every ancestor open, the chain
 *      equal to the authorized one) before the attempt started;
 *   2. the target was still absent after the attempt ended, and the helper
 *      releases its pins only after creating the target;
 *   3. the same helper then created and verified the target and exited 0,
 *      so it had not ended or refused (which would also release the pins).
 *
 * The refusal must be a sharing violation (libuv: EBUSY). Any other code,
 * for example EPERM from an open handle inside the folder or from
 * permissions, would not show that the pin caused it.
 */
export interface PinnedRename {
  outcome: 'not-attempted' | 'refused' | 'succeeded';
  code: string | null;
}

export interface PinnedRenameEvidence {
  pinned: boolean;
  rename: PinnedRename;
  /** The helper's target, looked up right after the attempt. */
  targetAfter: 'absent' | 'present' | 'unknown';
  /** The helper reported `created` with verify `ok`. */
  helperCreated: boolean;
  exitCode: number | null;
  completion: string;
}

export function describeRename(r: PinnedRename): string {
  return r.outcome === 'succeeded' ? 'SUCCEEDED (not expected)' : r.outcome === 'refused' ? `refused (${r.code ?? 'no code'})` : 'not attempted';
}

/** Null only when N7 was observed; otherwise what is wrong or missing. Missing evidence is never a pass. */
export function pinnedRenameProblem(e: PinnedRenameEvidence): string | null {
  if (e.rename.outcome === 'succeeded') return 'a pinned ancestor could be renamed (N7)';
  if (!e.pinned) return 'the helper never reported its chain pinned: N7 not observed';
  if (e.rename.outcome !== 'refused') return 'the rename was not attempted: N7 not observed';
  if (e.rename.code !== 'EBUSY') return `the rename was refused with ${e.rename.code ?? 'no code'}, not with a sharing violation (EBUSY): the pin is not shown to be the cause (N7)`;
  if (e.targetAfter !== 'absent') return `the target was ${e.targetAfter} right after the attempt: the pins are not proven held during it (N7 not observed)`;
  if (!e.helperCreated || e.exitCode !== 0 || e.completion !== 'clean') return 'the helper did not go on to create and verify its target cleanly: the pins are not proven held during the attempt (N7 not observed)';
  return null;
}
