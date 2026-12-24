/**
 * Assignment 008F (F-008F-1): the read-only file access of a fixture
 * world's work-root validation.
 *
 * Native fixture work roots live inside the real user profile on purpose
 * (design R: privacy of the fixtures). Rule V8 of the S2 validator refuses
 * a work root below a folder that holds a provider instruction or
 * configuration name (CLAUDE.md, .claude, ...). A developer's real profile
 * normally holds some, so the validator, correctly, refused every fixture
 * work root. Like the separation rules (V5), V8 is therefore evaluated for
 * the fixture, not for the real location around it: the presence checks of
 * exactly those names, directly inside the folders ABOVE the run container,
 * answer "absent".
 *
 * Nothing else changes: every other check of those folders (both reparse
 * detections, owners, rights, real path) is real, and inside the run
 * container and the case base the name checks are real too. Production code
 * never supplies this io. Native rows therefore never prove V5 or V8 for a
 * real location (S4).
 */
import path from 'node:path';
import { ANCESTOR_NAMES } from '../../../src/readiness/isolation.ts';
import type { WorkRootIo } from '../../../src/readiness/work-root.ts';

const V8_NAMES: ReadonlySet<string> = new Set(ANCESTOR_NAMES.map((n) => n.name.toLowerCase()));

/**
 * `above`: the components above the run container, drive root first (the
 * chain recorded when the fixture parent was verified). A path is masked
 * only when its parent is one of them, its name is one V8 checks, and it is
 * not itself a component of the chain.
 */
export function isV8NameAboveContainer(p: string, above: readonly string[]): boolean {
  const parents = new Set(above.map((c) => c.toLowerCase()));
  const full = path.win32.normalize(p).toLowerCase();
  return V8_NAMES.has(path.win32.basename(full)) && parents.has(path.win32.dirname(full)) && !parents.has(full);
}

export function fixtureWorkRootIo(inner: WorkRootIo, above: readonly string[]): WorkRootIo {
  return {
    ...inner,
    lstat: (p) => {
      if (isV8NameAboveContainer(p, above)) throw Object.assign(new Error('name check above the run container is not evaluated for a fixture (V8, 008F)'), { code: 'ENOENT' });
      return inner.lstat(p);
    },
  };
}
