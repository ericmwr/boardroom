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
 * `f` runs anew on every try: whatever must hold for a change is checked inside
 * it, never once before the loop (A-049-02; AttemptBase.change).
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
  readonly #doubted = new Map<number, string>();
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
      .map((o) => (this.#targets.has(o.seq) ? { ...o, target: this.#targets.get(o.seq)! } : o))
      .map((o) => (this.#doubted.has(o.seq) ? { ...o, provenance: 'observed' as const, basis: this.#doubted.get(o.seq)! } : o));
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

  /**
   * A-049-02: may this run change the object at `rel` now? Everything from the
   * drive root down to the object is looked at again: the folders above the
   * case base, the base, every folder in between, then the object itself. Each
   * must be the registered one, of its registered type, and proven created by
   * this run. Null when all of that holds, else the reason.
   */
  changeProblem(rel: string): string | null {
    const ports = this.portsForCleanup();
    const look = (p: string, want: RegisteredObject['identity'], kind: 'dir' | 'file' | 'link', what: string): string | null => {
      try {
        const st = ports.lstat(p);
        if (st.kind !== kind) return `${what} has another type now (${st.kind})`;
        return sameIdentity(st.identity, want) ? null : `${what} is not the registered object any more`;
      } catch (e) {
        return `${what} cannot be inspected (${codeOf(e)})`;
      }
    };
    for (const a of [...this.temp.chain, this.temp, this]) {
      const why = look(a.path, a.identity, 'dir', 'a folder above the fixture');
      if (why !== null) return why;
    }
    const parts = rel.split('\\');
    for (let i = 1; i <= parts.length; i++) {
      const o = this.find(parts.slice(0, i).join('\\'));
      const self = i === parts.length;
      const what = self ? 'the object' : 'a folder it is in';
      if (o === undefined) return `${what} is not registered`;
      if (o.provenance !== 'created' || o.identity === null) return `${what} is not proven created by this run`;
      const isDir = o.kind === 'dir' || o.kind === 'helper-dir';
      if (!self && !isDir) return `${what} is not a folder`;
      const why = look(this.abs(o.rel), o.identity, isDir ? 'dir' : o.kind === 'file' ? 'file' : 'link', what);
      if (why !== null) return why;
    }
    return null;
  }

  /**
   * Refuses a change of the object at `rel` and withdraws its proof of origin:
   * from now on nothing changes or removes it, and cleanup reports it as left.
   */
  doubt(rel: string, why: string): never {
    const o = this.find(rel);
    if (o !== undefined && !this.#doubted.has(o.seq)) this.#doubted.set(o.seq, `a change was refused: ${why}`);
    throw new HarnessError(`fixture object left as it is: ${why}`);
  }

  /** Changes a registered object, patiently; changeProblem() is asked again directly before every single try. */
  change<T>(rel: string, f: (abs: string) => T, also: () => string | null = () => null): T {
    return patiently(() => {
      const why = this.changeProblem(rel) ?? also();
      if (why !== null) this.doubt(rel, why);
      return f(this.abs(rel));
    });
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
    if (this.changeProblem(targetRel) !== null) throw new HarnessError('a link may point only to a registered object of this case base');
    const why = this.checkBeforeMutation(rel);
    if (why !== null) throw new HarnessError(`link not made: ${why}`);
    this.#log.append({ event: 'object-intent', base: this.name, rel, kind: 'junction' });
    make(this.abs(targetRel), this.abs(rel));
    this.adoptMade(rel, 'junction', { kind: 'exclusive-junction' });
    this.#targets.set(this.find(rel)!.seq, targetRel);
  }

  linkFile(rel: string, existingRel: string, make: (existing: string, link: string) => void): void {
    const o = this.find(existingRel);
    if (o === undefined || o.kind !== 'file' || o.identity === null || this.changeProblem(existingRel) !== null) throw new HarnessError('a hard link needs a registered file of this case base');
    const why = this.checkBeforeMutation(rel);
    if (why !== null) throw new HarnessError(`hard link not made: ${why}`);
    this.#log.append({ event: 'object-intent', base: this.name, rel, kind: 'file' });
    make(this.abs(existingRel), this.abs(rel));
    this.adoptMade(rel, 'file', { kind: 'exclusive-file', identity: o.identity });
  }

  /**
   * Removes the registered objects at and below `rel`, deepest first. Every
   * single try is preceded by changeProblem() (A-049-02). Never lists, never
   * recursive; stops at the first doubt, leaves the object where it is and the
   * rest to cleanupBase, which reports it.
   */
  removeOwn(rel: string, io: { unlink(p: string): void; rmdir(p: string): void }): string | null {
    const P = path.win32;
    const mine = this.registered().filter((o) => o.rel === rel || o.rel.startsWith(`${rel}\\`));
    mine.sort((a, b) => b.rel.split('\\').length - a.rel.split('\\').length || b.seq - a.seq);
    for (const o of mine) {
      if (o.provenance !== 'created') return 'an object is not proven created by this run';
      // Gone counts only where its own folder is still the registered one.
      const parent = P.dirname(o.rel);
      const why = parent === '.' ? null : this.changeProblem(parent);
      if (why !== null) return `its folder: ${why}`;
      if (this.release(o.rel)) continue;
      try {
        this.change(o.rel, (abs) => (o.kind === 'file' ? io.unlink(abs) : io.rmdir(abs)));
      } catch (e) {
        return e instanceof HarnessError ? e.message : `removal refused (${codeOf(e)})`;
      }
      if (!this.release(o.rel)) return 'the name is still present after its removal';
    }
    return null;
  }
}
