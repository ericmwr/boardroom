/**
 * S3-L40: identity-verified, deepest-first, non-recursive removal of the
 * objects one native run created (Assignment 005B.3E; proposal sections
 * 9.1 and 9.5; every W29 lesson, 005B.2E), with the 005B.3E.1 corrections
 * A-025-01 (trusted ancestors before any descendant), A-025-02 (only
 * objects proven created by this run) and A-025-04 (junctions only when
 * every detection agrees).
 *
 * The remover works from the run's registry only. It never lists a
 * directory to discover what to remove, so an entry the run did not
 * register is never removed, whatever its name.
 *
 *   Phase 0, the boundary (A-025-01; order A-027-01). Before anything below
 *   the base is looked at: the probe must confirm every component of the
 *   parent's chain, the parent and the base as directories that are not
 *   reparse points (one request; the probe itself goes root to leaf), and
 *   then, root to leaf, each must still be a plain directory with the
 *   identity recorded when it was verified (lstat). If any of that fails,
 *   nothing below the base is inspected or removed; every registered object
 *   is reported as left.
 *
 *   Phase 1, inspection root to leaf. An object is inspected only when its
 *   parent (the base, or a registered folder) was itself verified in this
 *   cleanup; a parent that is missing, changed, replaced, redirected or
 *   could not be inspected leaves everything beneath it uninspected and in
 *   place. An object this run cannot prove it created (A-025-02: provenance
 *   other than 'created', or no identity) is left without inspection.
 *   Otherwise lstat first (kind and the identity registered at creation),
 *   then one probe request per depth for the objects that passed lstat
 *   (never for anything below an unverified parent). A folder or file must
 *   be plain by both detections. A junction (A-025-04) must be a link by
 *   lstat AND a reparse point by the probe AND a junction (not a symbolic
 *   link or another reparse type) by its link facts, AND point at its
 *   registered sibling; a junction is never a parent and never entered.
 *
 *   Phase 2, removal deepest first, newest first. Immediately before each
 *   removal the object and its parent are checked again (lstat identity);
 *   then exactly one non-recursive call: rmdir for a folder or a junction
 *   (which removes the junction itself, never its target), unlink for a
 *   file. The base is removed last, after the boundary is checked again.
 *
 * Any doubt leaves the object in place with its reason, and every
 * registered ancestor of a left object is left too ("contains a left
 * object"), so nothing is forced. Independent siblings are still removed.
 * EACCES, EPERM, ENOTEMPTY, EBUSY, an identity change, an unexpected
 * reparse point, an object that cannot be inspected: all are reported,
 * none is retried or worked around. The remover has no operation that
 * changes attributes, permissions or ownership, never clears read-only,
 * never deletes recursively and never deletes by wildcard (S3-L40 spy).
 * Residual window: between the last check and the single removal call an
 * object could still be swapped (no handle-relative delete is used); the
 * base is private to the current user, and the removal is non-recursive,
 * so a swap can at most remove an empty folder or one file by that name.
 *
 * The result keeps the body's failure and the cleanup's failure apart
 * (`runWithBase`): a cleanup problem never hides the test's own result and
 * a test failure never hides a leftover.
 */
import { type AttributeFact, type BoundaryPorts, type FixtureBase, identityText, type RegisteredObject, sameIdentity, type StatFact } from './boundary.ts';

/** A-025-04: what a link is, by a third detection (Windows: the reparse tag via LinkType, the target via readlink). */
export interface LinkFact {
  type: 'junction' | 'symbolic-link' | 'other' | 'none';
  /** The target as the link states it (normalized), or null when it could not be read. */
  target: string | null;
}

export interface RemovePorts {
  lstat: BoundaryPorts['lstat'];
  attributes: BoundaryPorts['attributes'];
  /** Link facts of registered junctions only (never of anything else); null entries when unreadable. */
  linkFacts(paths: readonly string[]): Promise<(LinkFact | null)[]>;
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
  /** A-025-02: the object's registered provenance (not proven created objects are always left). */
  provenance?: RegisteredObject['provenance'];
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

const isDirKind = (k: RegisteredObject['kind']): boolean => k === 'dir' || k === 'helper-dir';

/** Removes every registered object of one base that is proven created and verified, then the base. */
export async function cleanupBase(base: FixtureBase, io: RemovePorts): Promise<CleanupResult> {
  const bports = base.portsForCleanup();
  const platform = bports.platform;
  const sep = platform === 'win32' ? '\\' : '/';
  const fold = (s: string): string => (platform === 'win32' ? s.toLowerCase() : s);
  const parentOf = (rel: string): string => {
    const i = rel.lastIndexOf(sep);
    return i === -1 ? '' : rel.slice(0, i);
  };
  const out: CleanupResult = { base: base.name, removed: [], left: [], vanished: [], complete: false };
  const all = base.registered();
  const leftRels = new Set<string>();
  const leave = (o: RegisteredObject, reason: string): void => {
    leftRels.add(o.rel);
    out.left.push({ rel: o.rel, kind: o.kind, reason, provenance: o.provenance, ...(o.descriptor !== undefined ? { descriptor: o.descriptor } : {}) });
  };
  const leaveBase = (reason: string): CleanupResult => {
    out.left.push({ rel: '', kind: 'base', reason });
    return out;
  };

  // ---- Phase 0: the temporary-folder chain and the base (A-025-01).
  const boundary: { path: string; identity: RegisteredObject['identity']; what: string }[] = [
    ...base.temp.chain.map((c) => ({ path: c.path, identity: c.identity, what: 'a fixture-parent ancestor (temporary-folder or Local chain)' })),
    { path: base.temp.path, identity: base.temp.identity, what: 'the fixture parent (temporary folder or run container)' },
    { path: base.path, identity: base.identity, what: 'the fixture base' },
  ];
  /** Identity continuity of the boundary, root to leaf (stops at the first difference). */
  const boundaryByLstat = (): string | null => {
    for (const b of boundary) {
      let st: StatFact;
      try {
        st = io.lstat(b.path);
      } catch (e) {
        return `${b.what} cannot be inspected (${codeOf(e)})`;
      }
      if (st.kind !== 'dir') return `${b.what} is no longer a plain directory (${st.kind})`;
      if (!sameIdentity(st.identity, b.identity)) return `${b.what} is not the object verified before (identity changed)`;
    }
    return null;
  };
  // A-027-01: both detections parent first. One probe request for the whole boundary (the probe never
  // inspects a child of a node it could not establish as plain), then Node lstat root to leaf, each
  // component only after its parent passed both; the first failure stops (nothing beneath it is touched).
  // A probe that throws ends the cleanup with an exception (runWithBase: "cleanup could not run"), as before.
  let why: string | null = null;
  const attrs: (AttributeFact | null)[] = await io.attributes(boundary.map((b) => b.path));
  {
    const bad = boundary.findIndex((_, i) => {
      const a = attrs[i];
      return a === null || a === undefined || !a.directory || a.reparsePoint;
    });
    if (!Array.isArray(attrs) || attrs.length !== boundary.length || bad !== -1) why = `the probe did not confirm ${bad === -1 ? 'the boundary' : boundary[bad]!.what} as a plain directory`;
  }
  if (why === null) why = boundaryByLstat();
  if (why !== null) {
    for (const o of all) leave(o, `not inspected: the fixture boundary could not be re-established (${why})`);
    return leaveBase(`the fixture boundary could not be re-established (${why})`);
  }

  // ---- Phase 1: inspection root to leaf, only beneath verified parents.
  const verifiedDirs = new Map<string, NonNullable<RegisteredObject['identity']>>([['', base.identity]]);
  const goneDirs = new Set<string>();
  const eligible: RegisteredObject[] = [];
  const maxDepth = all.reduce((m, o) => Math.max(m, depth(o.rel, sep)), 0);
  for (let d = 1; d <= maxDepth; d++) {
    const level = all.filter((o) => depth(o.rel, sep) === d).sort((a, b) => a.seq - b.seq);
    const passedLstat: { o: RegisteredObject; st: StatFact }[] = [];
    for (const o of level) {
      const parent = parentOf(o.rel);
      if (goneDirs.has(parent)) {
        out.vanished.push(o.rel);
        goneDirs.add(o.rel);
        continue;
      }
      if (!verifiedDirs.has(parent)) {
        leave(o, 'not inspected: its parent was not verified in this cleanup (missing, changed, redirected, left or not proven created)');
        continue;
      }
      if (o.provenance !== 'created' || o.identity === null) {
        leave(o, o.identity === null ? `not removed: no identity was recorded (${o.basis})` : `not removed: not proven created by this run (${o.provenance}: ${o.basis})`);
        continue;
      }
      let st: StatFact;
      try {
        st = io.lstat(base.abs(o.rel));
      } catch (e) {
        const c = codeOf(e);
        if (c === 'ENOENT') {
          out.vanished.push(o.rel);
          goneDirs.add(o.rel);
          continue;
        }
        leave(o, `cannot be inspected (${c}); not entered, not listed, not changed`);
        continue;
      }
      const want: StatFact['kind'] = o.kind === 'junction' ? 'link' : isDirKind(o.kind) ? 'dir' : 'file';
      if (st.kind !== want) {
        leave(o, st.kind === 'link' ? 'unexpected link or reparse point; never followed or entered' : `type changed (lstat ${st.kind}, registered ${o.kind})${o.kind === 'junction' ? '; a junction must be a link by lstat' : ''}`);
        continue;
      }
      if (!sameIdentity(st.identity, o.identity)) {
        leave(o, `identity changed since creation (recorded ${identityText(o.identity)})`);
        continue;
      }
      passedLstat.push({ o, st });
    }
    if (passedLstat.length === 0) continue;
    // Second detection for this level only: every path here has a verified parent.
    const attrs = await io.attributes(passedLstat.map((x) => base.abs(x.o.rel)));
    const junctions = passedLstat.filter((x, i) => x.o.kind === 'junction' && attrs[i] !== null && attrs[i] !== undefined && attrs[i]!.reparsePoint);
    const links = junctions.length > 0 ? await io.linkFacts(junctions.map((x) => base.abs(x.o.rel))) : [];
    passedLstat.forEach(({ o }, i) => {
      const a: AttributeFact | null = attrs[i] ?? null;
      if (a === null) {
        leave(o, 'the probe could not confirm the object (second detection missing)');
        return;
      }
      if (o.kind === 'junction') {
        if (!a.reparsePoint) {
          leave(o, 'lstat reports a link but the probe reports no reparse point (detections disagree)');
          return;
        }
        const j = junctions.findIndex((x) => x.o === o);
        const lf = j === -1 ? null : (links[j] ?? null);
        if (lf === null) {
          leave(o, 'the link facts could not be read (third detection missing)');
          return;
        }
        if (lf.type !== 'junction') {
          leave(o, `the reparse point is not a junction (${lf.type})`);
          return;
        }
        const expected = o.target === undefined ? null : base.abs(o.target);
        if (expected === null || lf.target === null || fold(lf.target) !== fold(expected)) {
          leave(o, lf.target === null ? 'the junction target could not be read' : 'the junction no longer points to its registered sibling');
          return;
        }
        eligible.push(o);
        return;
      }
      if (a.reparsePoint) {
        leave(o, 'unexpected reparse point (probe); never followed or entered');
        return;
      }
      if (isDirKind(o.kind) !== a.directory) {
        leave(o, `type changed (probe ${a.directory ? 'directory' : 'not a directory'}, registered ${o.kind})`);
        return;
      }
      eligible.push(o);
      if (isDirKind(o.kind)) verifiedDirs.set(o.rel, o.identity!);
    });
  }

  // ---- Phase 2: removal deepest first, newest first, each re-checked immediately before.
  const hasLeftBelow = (rel: string): boolean => [...leftRels].some((l) => l.startsWith(`${rel}${sep}`));
  const order = eligible.sort((a, b) => depth(b.rel, sep) - depth(a.rel, sep) || b.seq - a.seq);
  for (const o of order) {
    if (hasLeftBelow(o.rel)) {
      leave(o, 'contains an object that was left in place; not removed');
      continue;
    }
    const parent = parentOf(o.rel);
    const parentPath = parent === '' ? base.path : base.abs(parent);
    try {
      const ps = io.lstat(parentPath);
      if (ps.kind !== 'dir' || !sameIdentity(ps.identity, verifiedDirs.get(parent) ?? null)) {
        leave(o, 'its parent changed after inspection; not removed');
        continue;
      }
      const st = io.lstat(base.abs(o.rel));
      const want: StatFact['kind'] = o.kind === 'junction' ? 'link' : isDirKind(o.kind) ? 'dir' : 'file';
      if (st.kind !== want || !sameIdentity(st.identity, o.identity)) {
        leave(o, 'changed between inspection and removal; not removed');
        continue;
      }
    } catch (e) {
      leave(o, `cannot be re-checked before removal (${codeOf(e)}); not removed`);
      continue;
    }
    const op: 'rmdir' | 'unlink' = o.kind === 'file' ? 'unlink' : 'rmdir';
    try {
      if (op === 'unlink') io.unlink(base.abs(o.rel));
      else io.rmdir(base.abs(o.rel));
      out.removed.push({ rel: o.rel, op });
    } catch (e) {
      const c = codeOf(e);
      const reason =
        c === 'ENOTEMPTY' ? 'not empty: it holds entries this run did not create or could not remove; never listed or emptied' : c === 'EACCES' || c === 'EPERM' ? `removal refused (${c}); permissions and attributes are never changed to force it` : `removal failed (${c})`;
      leave(o, reason);
    }
  }

  // ---- The base: last, after the boundary is checked again.
  if (out.left.length > 0) return leaveBase('contains objects that were left in place; not removed');
  why = boundaryByLstat();
  if (why !== null) return leaveBase(`not removed: ${why}`);
  const [ba] = await io.attributes([base.path]);
  if (ba === null || ba === undefined || ba.reparsePoint || !ba.directory) return leaveBase('the base is no longer the registered plain directory');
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
  /** A-025-06: why cleanup was not started at all (a process unresolved), or null. */
  cleanupSkipped: string | null;
  /** Objects left untouched because the cleanup did not run (skipped or threw); empty when it ran. */
  preserved: LeftObject[];
}

/**
 * Runs a body with a fresh registered base and always tries to clean up
 * the base afterwards. Neither failure hides the other.
 *
 * A-025-06: `beforeCleanup` runs first, also when the body threw; it
 * settles every process of the case. When it reports a reason (a process
 * still active or its end unresolved) or throws, nothing in the fixture is
 * touched: no inspection, no removal; every registered object is preserved
 * and reported (`cleanupSkipped`).
 */
export async function runWithBase<T>(base: FixtureBase, io: RemovePorts, body: (b: FixtureBase) => Promise<T>, o: { beforeCleanup?: () => Promise<string | null> } = {}): Promise<BodyAndCleanup<T>> {
  let value: T | null = null;
  let bodyError: string | null = null;
  try {
    value = await body(base);
  } catch (e) {
    bodyError = e instanceof Error ? e.message : String(e);
  }
  let cleanup: CleanupResult | null = null;
  let cleanupError: string | null = null;
  let cleanupSkipped: string | null = null;
  if (o.beforeCleanup !== undefined) {
    try {
      cleanupSkipped = await o.beforeCleanup();
    } catch (e) {
      cleanupSkipped = `process settlement failed: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  if (cleanupSkipped !== null) {
    cleanupError = `cleanup not started: ${cleanupSkipped}; every fixture object was preserved`;
    return { value, bodyError, cleanup, cleanupError, cleanupSkipped, preserved: preservedObjects(base, `preserved: ${cleanupSkipped}`) };
  }
  try {
    cleanup = await cleanupBase(base, io);
    if (!cleanup.complete) cleanupError = `fixture left in place: ${cleanup.left.map((l) => `${l.rel === '' ? '<base>' : l.rel}: ${l.reason}`).join('; ')}`;
  } catch (e) {
    cleanupError = `cleanup could not run: ${e instanceof Error ? e.message : String(e)}`;
  }
  return { value, bodyError, cleanup, cleanupError, cleanupSkipped: null, preserved: cleanup === null ? preservedObjects(base, 'preserved: the cleanup did not complete its run') : [] };
}

/** Every registered object and the base, reported as left in place (no inspection). */
export function preservedObjects(base: FixtureBase, reason: string): LeftObject[] {
  return [...base.registered().map((x): LeftObject => ({ rel: x.rel, kind: x.kind, reason, provenance: x.provenance, ...(x.descriptor !== undefined ? { descriptor: x.descriptor } : {}) })), { rel: '', kind: 'base', reason }];
}
