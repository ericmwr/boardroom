/**
 * S3-L40: identity-verified, deepest-first, non-recursive removal of the
 * objects one native run created (Assignment 005B.3E; proposal sections
 * 9.1 and 9.5; every W29 lesson, 005B.2E).
 *
 * The remover works from the run's registry only. It never lists a
 * directory to discover what to remove, so an entry the run did not
 * register is never removed, whatever its name. For each registered object,
 * newest and deepest first:
 *
 *   1. its registered parent (or the base) must still be in place: an
 *      object whose parent was left is never reached;
 *   2. both detections are taken on the object itself: lstat of the path
 *      (never following it) and the probe's attributes; a folder or file
 *      must be plain by both, a junction must be a reparse point by both;
 *   3. its identity (dev, ino, birthtime) must equal the one registered
 *      right after its creation;
 *   4. only then one non-recursive call: rmdir for a folder or a junction
 *      (which removes the junction itself, never its target), unlink for a
 *      file.
 *
 * Any doubt leaves the object in place with its reason, and every
 * registered ancestor of a left object is left too ("contains a left
 * object"), so nothing is forced. Independent siblings are still removed.
 * EACCES, EPERM, ENOTEMPTY, EBUSY, an identity change, an unexpected
 * reparse point, an object that cannot be inspected: all are reported,
 * none is retried or worked around. The remover has no operation that
 * changes attributes, permissions or ownership, never clears read-only,
 * never deletes recursively and never deletes by wildcard (S3-L40 spy).
 *
 * The result keeps the body's failure and the cleanup's failure apart
 * (`runWithBase`): a cleanup problem never hides the test's own result and
 * a test failure never hides a leftover.
 */
import { type AttributeFact, type BoundaryPorts, type FixtureBase, identityText, type RegisteredObject, sameIdentity, type StatFact } from './boundary.ts';

export interface RemovePorts {
  lstat: BoundaryPorts['lstat'];
  attributes: BoundaryPorts['attributes'];
  /** Non-recursive removal of an empty folder or of a junction itself. */
  rmdir(p: string): void;
  /** Removal of one file. */
  unlink(p: string): void;
}

export interface LeftObject {
  /** Relative to the base ('' = the base itself). */
  rel: string;
  kind: RegisteredObject['kind'] | 'base';
  reason: string;
  /** Registered descriptor variant, when the object was created by the helper. */
  descriptor?: string;
}

export interface CleanupResult {
  base: string;
  removed: { rel: string; op: 'rmdir' | 'unlink' }[];
  left: LeftObject[];
  /** Objects that were already gone (not removed by this cleanup): an anomaly, reported. */
  vanished: string[];
  /** True when the base itself was removed (everything registered is gone). */
  complete: boolean;
}

function codeOf(e: unknown): string {
  return (e as NodeJS.ErrnoException | null)?.code ?? 'error';
}

function depth(rel: string, sep: string): number {
  return rel.split(sep).length;
}

/** Removes every registered object of one base, then the base. */
export async function cleanupBase(base: FixtureBase, io: RemovePorts): Promise<CleanupResult> {
  const platform = base.portsForCleanup().platform;
  const sep = platform === 'win32' ? '\\' : '/';
  const out: CleanupResult = { base: base.name, removed: [], left: [], vanished: [], complete: false };
  const objects = base.registered().sort((a, b) => depth(b.rel, sep) - depth(a.rel, sep) || b.seq - a.seq);
  const leftRels = new Set<string>();
  const leave = (o: { rel: string; kind: LeftObject['kind']; descriptor?: string | undefined }, reason: string): void => {
    leftRels.add(o.rel);
    out.left.push({ rel: o.rel, kind: o.kind, reason, ...(o.descriptor !== undefined ? { descriptor: o.descriptor } : {}) });
  };
  const hasLeftBelow = (rel: string): boolean => [...leftRels].some((l) => rel === '' || l.startsWith(`${rel}${sep}`));

  // Both detections for every remaining object in one probe run (root to leaf order is irrelevant here: nothing is entered).
  const attrs = await io.attributes(objects.map((o) => base.abs(o.rel)));

  for (let i = 0; i < objects.length; i++) {
    const o = objects[i]!;
    const abs = base.abs(o.rel);
    if (hasLeftBelow(o.rel)) {
      leave(o, 'contains an object that was left in place; not removed');
      continue;
    }
    if (o.identity === null) {
      leave(o, 'no identity was recorded at creation; never removed without one');
      continue;
    }
    let st: StatFact;
    try {
      st = io.lstat(abs);
    } catch (e) {
      const c = codeOf(e);
      if (c === 'ENOENT') {
        out.vanished.push(o.rel);
        continue;
      }
      // EACCES/EPERM: the object cannot be inspected. It is never listed, entered or changed.
      leave(o, `cannot be inspected (${c}); not entered, not listed, not changed`);
      continue;
    }
    const a: AttributeFact | null = attrs[i] ?? null;
    if (o.kind === 'junction') {
      const linkByLstat = st.kind === 'link';
      const linkByProbe = a !== null && a.reparsePoint;
      if (!linkByLstat && !linkByProbe) {
        leave(o, 'registered as a junction but neither detection reports a reparse point (replaced?)');
        continue;
      }
    } else {
      if (st.kind === 'link' || (a !== null && a.reparsePoint)) {
        leave(o, 'unexpected reparse point; never followed or entered');
        continue;
      }
      if (a === null) {
        leave(o, 'the probe could not confirm the object (second detection missing)');
        continue;
      }
      const wantDir = o.kind === 'dir' || o.kind === 'helper-dir';
      if (wantDir ? st.kind !== 'dir' || !a.directory : st.kind !== 'file' || a.directory) {
        leave(o, `type changed (lstat ${st.kind}, probe ${a.directory ? 'directory' : 'not a directory'})`);
        continue;
      }
    }
    if (!sameIdentity(st.identity, o.identity)) {
      leave(o, `identity changed since creation (recorded ${identityText(o.identity)})`);
      continue;
    }
    const op: 'rmdir' | 'unlink' = o.kind === 'file' ? 'unlink' : 'rmdir';
    try {
      if (op === 'unlink') io.unlink(abs);
      else io.rmdir(abs);
      out.removed.push({ rel: o.rel, op });
    } catch (e) {
      const c = codeOf(e);
      const why =
        c === 'ENOTEMPTY' ? 'not empty: it holds entries this run did not create or could not remove; never listed or emptied' : c === 'EACCES' || c === 'EPERM' ? `removal refused (${c}); permissions and attributes are never changed to force it` : `removal failed (${c})`;
      leave(o, why);
    }
  }

  // The base: same rules, last.
  if (out.left.length > 0) {
    out.left.push({ rel: '', kind: 'base', reason: 'contains objects that were left in place; not removed' });
    return out;
  }
  let st: StatFact;
  try {
    st = io.lstat(base.path);
  } catch (e) {
    out.left.push({ rel: '', kind: 'base', reason: `the base cannot be inspected (${codeOf(e)})` });
    return out;
  }
  const [ba] = await io.attributes([base.path]);
  if (st.kind !== 'dir' || ba === null || ba === undefined || ba.reparsePoint || !ba.directory || !sameIdentity(st.identity, base.identity)) {
    out.left.push({ rel: '', kind: 'base', reason: 'the base is no longer the registered plain directory' });
    return out;
  }
  try {
    io.rmdir(base.path);
    out.complete = true;
  } catch (e) {
    const c = codeOf(e);
    out.left.push({ rel: '', kind: 'base', reason: c === 'ENOTEMPTY' ? 'not empty: it holds entries this run did not create; never listed or emptied' : `removal failed (${c})` });
  }
  return out;
}

/** The result of one native case body plus its fixture cleanup, kept apart. */
export interface BodyAndCleanup<T> {
  value: T | null;
  bodyError: string | null;
  cleanup: CleanupResult | null;
  cleanupError: string | null;
}

/**
 * Runs a body with a fresh registered base and always cleans up the base
 * afterwards. Neither failure hides the other.
 */
export async function runWithBase<T>(base: FixtureBase, io: RemovePorts, body: (b: FixtureBase) => Promise<T>): Promise<BodyAndCleanup<T>> {
  let value: T | null = null;
  let bodyError: string | null = null;
  try {
    value = await body(base);
  } catch (e) {
    bodyError = e instanceof Error ? e.message : String(e);
  }
  let cleanup: CleanupResult | null = null;
  let cleanupError: string | null = null;
  try {
    cleanup = await cleanupBase(base, io);
    if (!cleanup.complete) cleanupError = `fixture left in place: ${cleanup.left.map((l) => `${l.rel === '' ? '<base>' : l.rel}: ${l.reason}`).join('; ')}`;
  } catch (e) {
    cleanupError = `cleanup could not run: ${e instanceof Error ? e.message : String(e)}`;
  }
  return { value, bodyError, cleanup, cleanupError };
}
