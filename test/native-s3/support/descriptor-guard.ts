/**
 * Stage descriptor guard of the S3 native suite (Assignment 005B.3F.2;
 * plan 005B.3F.1A section 2.3 item 2).
 *
 * Under design R stage C starts the creating test-variant helper (for the
 * run container and every case base), so the descriptors a stage may ask
 * for are fixed per stage, before any process starts:
 *
 *   stage C   'private' only (the stage C private-creation authorization);
 *   stage D   the approved test variants of E-2 (ii) (NATIVE_DESCRIPTORS:
 *             never the null DACL, A-025-03; since 008A never the empty
 *             DACL or no-user-entry, and only descriptors that pass the
 *             structural cleanability screen, 4C-3);
 *   A, B, E   nothing (they never create fixtures).
 *
 * Any other request is a harness refusal before the helper starts, never a
 * silent substitution. The policy is taken from an authorization the gate
 * issued (requireTier); without one, nothing may be started. The native
 * test-variant helper enforces the container and case-base rule a second
 * time on its own (helper-pure.h hp_fixture_descriptor_ok), so this guard is
 * not the only protection.
 */
import { nativeCreationProblem } from './cleanability.ts';
import { NATIVE_DESCRIPTORS } from './descriptors.ts';
import type { NativeAuthorization, Stage } from './gate.ts';
import { requireTier, STAGE_TIER } from './gate.ts';

export const STAGE_DESCRIPTORS: Readonly<Record<Stage, readonly string[]>> = Object.freeze({
  A: [],
  B: [],
  C: ['private'],
  D: NATIVE_DESCRIPTORS,
  E: [],
});

let active: Stage | null = null;

/** The runner activates the policy of the stage it was authorized for (once per run). */
export function activateDescriptorPolicy(auth: NativeAuthorization): void {
  requireTier(auth, STAGE_TIER[auth.stage]);
  active = auth.stage;
}

/** Tests only (cloud): forget the active policy. */
export function resetDescriptorPolicy(): void {
  active = null;
}

/** Throws (before any process starts) unless the active stage may create `descriptor`. */
export function guardDescriptor(descriptor: string): void {
  if (active === null) throw new Error('no native stage is active: the test-variant helper may not be started');
  if (!STAGE_DESCRIPTORS[active].includes(descriptor)) throw new Error(`stage ${active} may not create the ${descriptor} descriptor (stage C: private only; the null DACL, the empty DACL and no-user-entry never); nothing was started`);
  // 008A (4C-3): whatever the stage policy says, a descriptor that is retired or that fails the structural
  // cleanability screen is refused here, before any process starts. A structural screen only: never removal evidence.
  const problem = nativeCreationProblem(descriptor);
  if (problem !== null) throw new Error(`${problem}; nothing was started`);
}
