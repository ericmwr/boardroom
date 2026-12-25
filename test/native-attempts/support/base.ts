/**
 * The case base of the attempt verification suite (Assignment 010D): the
 * accepted S3 fixture base (test/native-s3/support/boundary.ts) with the four
 * things attempt folders add. Its rules are unchanged: every object is
 * registered with creation evidence, only registered objects are ever removed,
 * and cleanupBase still works from this registry alone.
 *
 *   release()     the production code removed a registered object itself
 *   linkTo()      a junction or symbolic link to a registered object elsewhere
 *                 in the SAME case base (the S3 rule allows siblings only)
 *   linkFile()    a second name of a registered file, both inside the base
 *   removeOwn()   removes this run's registered objects below one folder, one
 *                 by one: what a person would do before acknowledge()
 */
import path from 'node:path';
import { api, codeOf, type CreationEvidence, FixtureBase, type Ledger, type RegisteredObject, sameIdentity } from '../../native-s3/support/boundary.ts';
import { HarnessError } from '../../native-s3/support/case.ts';

export const KEEP = 'keep';

/**
 * For the suite's own preparation and clearing only, never for the code under
 * test: a virus scanner may hold a new file for a moment. A few seconds at most.
 */
export function patiently<T>(f: () => T): T {
  for (let i = 0; ; i++) {
    try {
      return f();
    } catch (e) {
      if (i === 40 || !['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(codeOf(e))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

export class AttemptBase extends FixtureBase {
  readonly #released = new Set<number>();
  readonly #targets = new Map<number, string>();
  readonly #log: Ledger;

  constructor(from: FixtureBase, ledger: Ledger) {
    super({ path: from.path, identity: from.identity, temp: from.temp, privacy: from.privacy, ports: from.portsForCleanup(), ledger });
    this.#log = ledger;
    for (const o of from.registered()) this.restoreObject(o.rel, o.kind, o.identity, o.provenance);
  }

  /** Everything registered and not yet removed; a junction carries its registered target. */
  override registered(): RegisteredObject[] {
    return super
      .registered()
      .filter((o) => !this.#released.has(o.seq))
      .map((o) => (this.#targets.has(o.seq) ? { ...o, target: this.#targets.get(o.seq)! } : o));
  }

  /** How many objects were registered here, and how many of them the code under test (or a case) removed. */
  madeCount(): { made: number; released: number } {
    return { made: super.registered().length, released: this.#released.size };
  }

  find(rel: string): RegisteredObject | undefined {
    return this.registered().find((o) => o.rel === rel);
  }

  rel(abs: string): string {
    return api(this.portsForCleanup()).relative(this.path, abs);
  }

  /** The registered object is still at its path with its registered identity. */
  unchanged(rel: string): boolean {
    const o = this.find(rel);
    try {
      return o !== undefined && sameIdentity(this.portsForCleanup().lstat(this.abs(rel)).identity, o.identity);
    } catch {
      return false;
    }
  }

  absent(rel: string): boolean {
    try {
      this.portsForCleanup().lstat(this.abs(rel));
      return false;
    } catch (e) {
      return codeOf(e) === 'ENOENT';
    }
  }

  /** Ends the registration of an object that is really gone; false when it is not. */
  release(rel: string): boolean {
    const o = this.find(rel);
    if (o === undefined) return true;
    if (!this.absent(rel)) return false;
    this.#released.add(o.seq);
    return true;
  }

  /** Registers an object made by a process of this run, from that process's own evidence. */
  adoptMade(rel: string, kind: 'dir' | 'file' | 'junction', evidence: CreationEvidence): void {
    if (this.find(rel) !== undefined || this.absent(rel)) return;
    const o = this.adopt(rel, kind, evidence);
    if ('ok' in o || o.provenance !== 'created') throw new HarnessError(`a fixture object could not be registered (${'ok' in o ? o.reason : o.basis})`);
  }

  /** A folder of this run, made by Node with inherited permissions. */
  folder(rel: string): string {
    const r = this.mkdir(rel);
    if (!r.ok) throw new HarnessError(`fixture folder: ${r.reason}`);
    return this.abs(rel);
  }

  linkTo(rel: string, targetRel: string, make: (target: string, link: string) => void): void {
    if (this.find(targetRel) === undefined || !this.unchanged(targetRel)) throw new HarnessError('a link may point only to a registered object of this case base');
    const why = this.checkBeforeMutation(rel);
    if (why !== null) throw new HarnessError(`link not made: ${why}`);
    this.#log.append({ event: 'object-intent', base: this.name, rel, kind: 'junction' });
    make(this.abs(targetRel), this.abs(rel));
    this.adoptMade(rel, 'junction', { kind: 'exclusive-junction' });
    this.#targets.set(this.find(rel)!.seq, targetRel);
  }

  linkFile(rel: string, existingRel: string, make: (existing: string, link: string) => void): void {
    const o = this.find(existingRel);
    if (o === undefined || o.kind !== 'file' || o.identity === null || !this.unchanged(existingRel)) throw new HarnessError('a hard link needs a registered file of this case base');
    const why = this.checkBeforeMutation(rel);
    if (why !== null) throw new HarnessError(`hard link not made: ${why}`);
    this.#log.append({ event: 'object-intent', base: this.name, rel, kind: 'file' });
    make(this.abs(existingRel), this.abs(rel));
    this.adoptMade(rel, 'file', { kind: 'exclusive-file', identity: o.identity });
  }

  /**
   * Removes the registered objects at and below `rel`, deepest first, each
   * after an identity check of itself and its parent. Never lists, never
   * recursive; stops at the first doubt and leaves the rest to cleanupBase.
   */
  removeOwn(rel: string, io: { unlink(p: string): void; rmdir(p: string): void }): string | null {
    const P = path.win32;
    const mine = this.registered().filter((o) => o.rel === rel || o.rel.startsWith(`${rel}\\`));
    mine.sort((a, b) => b.rel.split('\\').length - a.rel.split('\\').length || b.seq - a.seq);
    for (const o of mine) {
      if (o.provenance !== 'created') return 'an object is not proven created by this run';
      if (this.release(o.rel)) continue;
      const parent = P.dirname(o.rel);
      if (!this.unchanged(o.rel) || (parent !== '.' && !this.unchanged(parent))) return 'an object or its parent changed';
      try {
        patiently(() => (o.kind === 'file' ? io.unlink(this.abs(o.rel)) : io.rmdir(this.abs(o.rel))));
      } catch (e) {
        return `removal refused (${codeOf(e)})`;
      }
      if (!this.release(o.rel)) return 'the name is still present after its removal';
    }
    return null;
  }
}
