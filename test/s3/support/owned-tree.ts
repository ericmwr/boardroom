/**
 * Proven-ownership lifecycle of cloud regression fixtures (Assignment
 * 005B.3F.3A, A-028-05; redesigned in 005B.3F.3B for A-028-06 and A-028-07).
 *
 * An OwnedTree is one fresh folder made by this process (mkdtemp: a new
 * random name under the host temporary folder). Every object beneath it is
 * eligible for automatic removal ONLY when this tree holds affirmative
 * creation evidence for it:
 *
 *   - a folder made by a non-recursive `mkdir` (which fails on an existing
 *     name) beneath an established parent;
 *   - a file opened with O_CREAT | O_EXCL (never an existing name, never
 *     through a final link where the platform offers O_NOFOLLOW), its
 *     identity taken from the creating descriptor (fstat) before anything
 *     is written;
 *   - a link made by `symlink` (fails on an existing name), or a second
 *     name made by `link` to a registered file of this tree;
 *   - the identity a wrapped creator reports from its own creating
 *     descriptor (FixtureBase creators, `exclusiveWrite`).
 *
 * A successful write, append, non-exclusive open, a name that matches, an
 * existence check after a call or a prior absence is never creation
 * evidence (A-028-07). Writing to or appending to an existing object is
 * allowed only for a registered object whose current identity (checked on
 * the opened descriptor, BEFORE any byte is changed) equals the recorded
 * one; an unregistered existing object is refused without being modified.
 * A rename moves a registration only when the renamed object keeps its
 * identity; each path holds exactly one identity (no historical sets), and
 * an identity freshly created at another path makes an older registration
 * of the same identity stale (identity reuse), never adoptable.
 *
 * Ancestors first (A-028-06): every operation, inspection included, first
 * establishes the chain from the file-system root down to the parent of the
 * object: each component by `lstat` (a plain directory, not a link, the
 * identity recorded when the tree was made or the component created), and
 * then `realpath` of the parent must equal its lexical path (a second
 * detection: it catches a redirecting reparse point that lstat reports as
 * a plain folder). Nothing beneath a missing, replaced, unverified or
 * redirected component is inspected or changed. Limitation (recorded, not
 * hidden): lstat plus realpath are not a universal Windows reparse-point
 * detection (a non-redirecting reparse type can look plain), and the checks
 * are path based (Node has no handle-relative operations), so a concurrent
 * actor with delete-child rights on the temporary folder could still race
 * a check; see the 005B.3F.3A investigation record, section 15.
 *
 * `dispose()` removes registered objects whose kind and identity still
 * match, deepest first, one non-recursive `rmdir` or `unlink` each (a link
 * as itself), each right after its parent chain was re-established, and
 * the root last. It never lists, never recurses, never follows a link,
 * never changes a permission or an attribute and never matches by name or
 * prefix; everything else is preserved and reported. A test's teardown in
 * a `finally` uses `settle()`, which never throws (an original assertion
 * failure is never replaced by a cleanup failure); the file-level hook
 * fails the file afterwards with every cleanup problem.
 *
 * Every file-system call goes through TreeOps, so tests can inject faults
 * and record an operation trace (prohibited operations never occur).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import type { JournalFsOps } from '../../../src/workroot/journal-file.ts';

const C = fs.constants;
const NOFOLLOW = C.O_NOFOLLOW ?? 0;
const EXCL_CREATE = C.O_WRONLY | C.O_CREAT | C.O_EXCL | NOFOLLOW;

export type Kind = 'dir' | 'file' | 'link' | 'unknown';

/** The only file-system calls an OwnedTree makes. No listing, recursion, permission or attribute call exists here. */
export interface TreeOps {
  lstat(p: string): fs.BigIntStats;
  realpath(p: string): string;
  mkdtemp(prefixPath: string): string;
  mkdir(p: string): void;
  open(p: string, flags: number, mode?: number): number;
  fstat(fd: number): fs.BigIntStats;
  ftruncate(fd: number): void;
  write(fd: number, data: Uint8Array): void;
  close(fd: number): void;
  symlink(target: string, p: string, type?: 'dir' | 'file' | 'junction'): void;
  link(existing: string, p: string): void;
  rename(from: string, to: string): void;
  rmdir(p: string): void;
  unlink(p: string): void;
}

export const HOST_OPS: TreeOps = {
  lstat: (p) => fs.lstatSync(p, { bigint: true }),
  realpath: (p) => fs.realpathSync.native(p),
  mkdtemp: (p) => fs.mkdtempSync(p),
  mkdir: (p) => fs.mkdirSync(p), // never recursive
  open: (p, flags, mode) => fs.openSync(p, flags, mode),
  fstat: (fd) => fs.fstatSync(fd, { bigint: true }),
  ftruncate: (fd) => fs.ftruncateSync(fd, 0),
  write: (fd, data) => {
    let off = 0;
    while (off < data.length) off += fs.writeSync(fd, data, off, data.length - off);
  },
  close: (fd) => fs.closeSync(fd),
  symlink: (t, p, type) => fs.symlinkSync(t, p, type),
  link: (a, b) => fs.linkSync(a, b),
  rename: (a, b) => fs.renameSync(a, b),
  rmdir: (p) => fs.rmdirSync(p), // never recursive
  unlink: (p) => fs.unlinkSync(p),
};

export interface TraceEntry {
  op: keyof TreeOps;
  path: string;
}

/** Wraps ops so every call is recorded (descriptor calls record the path they were opened from). */
export function tracedOps(base: TreeOps, trace: TraceEntry[]): TreeOps {
  const fdPath = new Map<number, string>();
  const at = (op: keyof TreeOps, p: string) => trace.push({ op, path: p });
  return {
    lstat: (p) => (at('lstat', p), base.lstat(p)),
    realpath: (p) => (at('realpath', p), base.realpath(p)),
    mkdtemp: (p) => (at('mkdtemp', p), base.mkdtemp(p)),
    mkdir: (p) => (at('mkdir', p), base.mkdir(p)),
    open: (p, f, m) => {
      at('open', p);
      const fd = base.open(p, f, m);
      fdPath.set(fd, p);
      return fd;
    },
    fstat: (fd) => (at('fstat', fdPath.get(fd) ?? `fd ${fd}`), base.fstat(fd)),
    ftruncate: (fd) => (at('ftruncate', fdPath.get(fd) ?? `fd ${fd}`), base.ftruncate(fd)),
    write: (fd, d) => (at('write', fdPath.get(fd) ?? `fd ${fd}`), base.write(fd, d)),
    close: (fd) => (at('close', fdPath.get(fd) ?? `fd ${fd}`), base.close(fd)),
    symlink: (t, p, type) => (at('symlink', p), base.symlink(t, p, type)),
    link: (a, b) => (at('link', b), base.link(a, b)),
    rename: (a, b) => (at('rename', `${a} -> ${b}`), base.rename(a, b)),
    rmdir: (p) => (at('rmdir', p), base.rmdir(p)),
    unlink: (p) => (at('unlink', p), base.unlink(p)),
  };
}

export interface TreeRules {
  api: typeof path.posix;
  caseInsensitive: boolean;
}
const HOST_RULES: TreeRules = { api: path, caseInsensitive: process.platform === 'win32' };

export interface DisposeResult {
  /** Every object left in place, relative to the parent of the root, with the reason. */
  left: string[];
  /** Objects removed, in order (relative to the parent of the root). */
  removed: string[];
  /** Registrations dropped because their identity was created anew elsewhere (identity reuse), and similar facts. */
  notes: string[];
}

export function identityKey(s: { dev: bigint; ino: bigint; birthtimeNs: bigint }): string {
  return `${s.dev}:${s.ino}:${s.birthtimeNs > 0n ? s.birthtimeNs : 0n}`;
}

/** The kind of an lstat result. A link is never "a folder": isSymbolicLink wins (Windows junctions are reported as links by Node). */
export function kindOf(s: fs.BigIntStats): Kind {
  if (s.isSymbolicLink()) return 'link';
  if (s.isDirectory()) return 'dir';
  if (s.isFile()) return 'file';
  return 'unknown';
}

export class TreeRefusal extends Error {
  readonly code = 'ETREEREFUSED';
}

type Via = 'mkdtemp' | 'mkdir' | 'exclusive-open' | 'symlink' | 'hardlink' | 'creator-evidence';
interface Entry {
  p: string;
  id: string;
  kind: Kind;
  via: Via;
}

const LIVE = new Set<OwnedTree>();
/** Cleanup problems deferred by settle(): reported by the file-level hook, never thrown in a finally. */
const DEFERRED: string[] = [];

after(() => {
  for (const t of [...LIVE]) DEFERRED.push(...t.dispose().left);
  const problems = DEFERRED.splice(0);
  if (problems.length > 0) throw new Error(`fixture objects left in place (not removed, inspect manually):\n  ${problems.join('\n  ')}`);
});

/** Takes (and clears) the deferred cleanup problems: for tests that provoke one on purpose. */
export function takeDeferredProblems(): string[] {
  return DEFERRED.splice(0);
}

export class OwnedTree {
  /** The root, a real path on the host (or in the injected ops' namespace). */
  readonly root: string;
  private readonly ops: TreeOps;
  private readonly rules: TreeRules;
  /** The file-system root down to the parent of the root, with the identities seen when the tree was made. */
  private readonly ancestors: { p: string; id: string }[];
  private readonly rootId: string;
  private readonly entries = new Map<string, Entry>();
  private readonly notes: string[] = [];
  private disposed = false;

  private constructor(root: string, rootId: string, ancestors: { p: string; id: string }[], ops: TreeOps, rules: TreeRules) {
    this.root = root;
    this.rootId = rootId;
    this.ancestors = ancestors;
    this.ops = ops;
    this.rules = rules;
  }

  /**
   * Makes the root exclusively (mkdtemp) under the host temporary folder,
   * after establishing that folder's chain root to leaf.
   */
  static create(prefix: string, o: { ops?: TreeOps; tmp?: string; rules?: TreeRules } = {}): OwnedTree {
    // br-s3-* is the native suite's fixture namespace (stage E counts %TEMP%\br-s3-* as legacy fixtures): never a cloud test fixture.
    if (!/^br-[a-z0-9-]+-$/.test(prefix) || prefix.startsWith('br-s3-')) throw new Error(`fixture prefix ${JSON.stringify(prefix)} refused (br-<name>-, never br-s3-)`);
    const ops = o.ops ?? HOST_OPS;
    const rules = o.rules ?? HOST_RULES;
    const P = rules.api;
    const tmp = o.tmp ?? ops.realpath(os.tmpdir());
    if (!P.isAbsolute(tmp) || P.normalize(tmp) !== tmp) throw new TreeRefusal('the temporary folder is not a plain absolute path');
    const chain: string[] = [];
    for (let cur = tmp; ; cur = P.dirname(cur)) {
      chain.unshift(cur);
      if (P.dirname(cur) === cur) break;
    }
    const ancestors: { p: string; id: string }[] = [];
    for (const p of chain) {
      const st = ops.lstat(p);
      if (kindOf(st) !== 'dir') throw new TreeRefusal(`an ancestor of the temporary folder is not a plain folder (${kindOf(st)})`);
      ancestors.push({ p, id: identityKey(st) });
    }
    if (!sameP(rules, ops.realpath(tmp), tmp)) throw new TreeRefusal('the temporary folder resolves elsewhere (redirected)');
    const root = ops.mkdtemp(P.join(tmp, prefix));
    const st = ops.lstat(root);
    if (kindOf(st) !== 'dir') throw new TreeRefusal('the new fixture root is not a plain folder');
    const t = new OwnedTree(root, identityKey(st), ancestors, ops, rules);
    const why = t.establish(root);
    if (why !== null) throw new TreeRefusal(`the new fixture root is not established: ${why}`);
    LIVE.add(t);
    return t;
  }

  /** Is the path the root or beneath it (lexically; never sufficient alone: every operation also establishes the chain)? */
  inside(p: string): boolean {
    const P = this.rules.api;
    return sameP(this.rules, p, this.root) || (p.length > this.root.length + 1 && sameP(this.rules, p.slice(0, this.root.length + 1), this.root + P.sep));
  }

  private key(p: string): string {
    const k = this.rules.api.relative(this.root, p);
    return this.rules.caseInsensitive ? k.toLowerCase() : k;
  }

  private check(p: string): void {
    if (this.disposed) throw new TreeRefusal('fixture already disposed');
    const P = this.rules.api;
    if (!P.isAbsolute(p) || P.normalize(p) !== p || !this.inside(p) || sameP(this.rules, p, this.root)) throw new TreeRefusal(`not beneath this test's fixture root (refused): ${JSON.stringify(P.basename(p))}`);
  }

  /** Is this exact path registered (with creation evidence)? */
  registered(p: string): boolean {
    return this.entries.has(this.key(p));
  }

  /**
   * Establishes `dir` root to leaf: every ancestor of the root, the root, and
   * every registered folder beneath it down to `dir`, each a plain folder
   * with its recorded identity; then realpath(dir) must equal dir. Stops at
   * the first component that fails (nothing beneath it is touched). Returns
   * null when established, else the reason.
   */
  establish(dir: string): string | null {
    const P = this.rules.api;
    try {
      for (const a of this.ancestors) {
        const st = this.ops.lstat(a.p);
        if (kindOf(st) !== 'dir') return `an ancestor of the fixture root is no longer a plain folder (${kindOf(st)})`;
        if (identityKey(st) !== a.id) return 'an ancestor of the fixture root was replaced (identity differs)';
      }
      const rs = this.ops.lstat(this.root);
      if (kindOf(rs) !== 'dir') return `the fixture root is no longer a plain folder (${kindOf(rs)})`;
      if (identityKey(rs) !== this.rootId) return 'the fixture root was replaced (identity differs)';
      if (!sameP(this.rules, dir, this.root)) {
        if (!this.inside(dir)) return 'outside the fixture root';
        let cur = this.root;
        for (const part of P.relative(this.root, dir).split(P.sep)) {
          cur = P.join(cur, part);
          const e = this.entries.get(this.key(cur));
          if (e === undefined) return `a folder on the way is not one this test created (${part})`;
          if (e.kind !== 'dir') return `a component on the way is a registered ${e.kind}, not a folder (${part})`;
          const st = this.ops.lstat(cur);
          if (kindOf(st) !== 'dir') return `a folder on the way is no longer a plain folder (${part}: ${kindOf(st)})`;
          if (identityKey(st) !== e.id) return `a folder on the way was replaced (${part}: identity differs)`;
        }
      }
      if (!sameP(this.rules, this.ops.realpath(dir), dir)) return 'the folder resolves elsewhere (redirected; a reparse point lstat did not show)';
      return null;
    } catch (e) {
      return `not established (${(e as NodeJS.ErrnoException).code ?? 'error'})`;
    }
  }

  /** The fixture root and its ancestors only (for read-only inspection by the simulated namespace). */
  establishRoot(): string | null {
    return this.establish(this.root);
  }

  /** Refuses unless `p` is beneath the root and its parent chain is established. */
  requireParent(p: string): void {
    this.check(p);
    const why = this.establish(this.rules.api.dirname(p));
    if (why !== null) throw new TreeRefusal(`refused: the parent is not established: ${why}`);
  }

  private register(p: string, id: string, kind: Kind, via: Via): void {
    const k = this.key(p);
    if (via !== 'hardlink') {
      // An identity just created cannot belong to an object registered earlier: that registration is stale (identity reuse).
      for (const [ok, e] of this.entries) {
        if (ok !== k && e.id === id) {
          this.entries.delete(ok);
          this.notes.push(`${this.rel(e.p)}: registration dropped: its identity was created anew at ${this.rel(p)} (identity reuse; the old object is gone)`);
        }
      }
    }
    this.entries.set(k, { p, id, kind, via });
  }

  private rel(p: string): string {
    const P = this.rules.api;
    return P.relative(P.dirname(this.root), p).split(P.sep).join('/');
  }

  /** Non-recursive mkdir beneath an established parent; registered from the new folder. */
  mkdir(p: string): void {
    this.requireParent(p);
    this.ops.mkdir(p); // EEXIST for an existing name: never adopted
    const st = this.ops.lstat(p);
    if (kindOf(st) !== 'dir') throw new TreeRefusal('the new folder is not a plain folder');
    this.register(p, identityKey(st), 'dir', 'mkdir');
  }

  /** Every missing component from the root down to `p`: registered ones are kept, anything else existing is refused. */
  mkdirChain(p: string): void {
    this.check(p);
    const P = this.rules.api;
    let cur = this.root;
    for (const x of P.relative(this.root, p).split(P.sep)) {
      cur = P.join(cur, x);
      if (!this.registered(cur)) this.mkdir(cur);
    }
    const why = this.establish(p);
    if (why !== null) throw new TreeRefusal(`refused: ${why}`);
  }

  /** Exclusive creation (O_CREAT | O_EXCL); the identity comes from the creating descriptor before any byte is written. */
  createFile(p: string, data: string | Uint8Array = '', mode = 0o600): void {
    const fd = this.openCreate(p, mode);
    try {
      this.ops.write(fd, bytes(data));
    } finally {
      this.ops.close(fd);
    }
  }

  /** Exclusive open for creation; registered from fstat of the descriptor. The caller closes it. */
  openCreate(p: string, mode = 0o600): number {
    this.requireParent(p);
    const fd = this.ops.open(p, EXCL_CREATE, mode); // EEXIST for an existing name: nothing changed, nothing adopted
    let st: fs.BigIntStats;
    try {
      st = this.ops.fstat(fd);
    } catch (e) {
      this.ops.close(fd);
      throw e;
    }
    this.register(p, identityKey(st), 'file', 'exclusive-open');
    return fd;
  }

  /**
   * Opens a REGISTERED file for writing without creating ('w' truncates,
   * 'a' appends, 'r+' neither): the descriptor's identity is compared with
   * the registration before anything changes; a mismatch closes the
   * descriptor and refuses with the content untouched. The caller closes it.
   */
  openOwned(p: string, how: 'w' | 'a' | 'r+'): number {
    this.requireParent(p);
    const e = this.entries.get(this.key(p));
    if (e === undefined || e.kind !== 'file') throw new TreeRefusal(`refused: ${JSON.stringify(this.rules.api.basename(p))} is not a file this test created (never adopted, never modified)`);
    const fd = this.ops.open(p, (how === 'a' ? C.O_WRONLY | C.O_APPEND : how === 'w' ? C.O_WRONLY : C.O_RDWR) | NOFOLLOW); // no O_CREAT, no O_TRUNC
    try {
      const st = this.ops.fstat(fd);
      if (kindOf(st) !== 'file' || identityKey(st) !== e.id) throw new TreeRefusal('refused: the object at that name is not the one this test created (identity differs); nothing written');
      if (how === 'w') this.ops.ftruncate(fd);
      return fd;
    } catch (err) {
      this.ops.close(fd);
      throw err;
    }
  }

  /** Replaces the content of a registered file (identity checked first). */
  writeOwned(p: string, data: string | Uint8Array): void {
    const fd = this.openOwned(p, 'w');
    try {
      this.ops.write(fd, bytes(data));
    } finally {
      this.ops.close(fd);
    }
  }

  /** Appends to a registered file (identity checked first). */
  appendOwned(p: string, data: string | Uint8Array): void {
    const fd = this.openOwned(p, 'a');
    try {
      this.ops.write(fd, bytes(data));
    } finally {
      this.ops.close(fd);
    }
  }

  /** A link object (registered as the link itself, never its target). */
  symlink(target: string, p: string, type?: 'dir' | 'file' | 'junction'): void {
    this.requireParent(p);
    this.ops.symlink(target, p, type); // EEXIST for an existing name
    const st = this.ops.lstat(p);
    if (kindOf(st) !== 'link') throw new TreeRefusal('the new link is not reported as a link');
    this.register(p, identityKey(st), 'link', 'symlink');
  }

  /** A second name for a registered file (exclusive: `link` fails on an existing name); same identity by design. */
  hardlink(existing: string, p: string): void {
    this.requireParent(existing);
    this.requireParent(p);
    const e = this.entries.get(this.key(existing));
    if (e === undefined || e.kind !== 'file') throw new TreeRefusal('refused: a hard link only to a file this test created');
    const before = this.ops.lstat(existing);
    if (identityKey(before) !== e.id) throw new TreeRefusal('refused: the file at that name is not the one this test created');
    this.ops.link(existing, p);
    const st = this.ops.lstat(p);
    if (kindOf(st) !== 'file' || identityKey(st) !== e.id) throw new TreeRefusal('the new name does not show the registered file (identity differs)');
    this.register(p, e.id, 'file', 'hardlink');
  }

  /**
   * Records the identity a creator reported from its own creating
   * descriptor (creation evidence), after checking that the object at the
   * name now is that object. Nothing is recorded from existence alone.
   */
  recordCreatorEvidence(p: string, id: { dev: bigint; ino: bigint; birth: bigint | null }): void {
    this.requireParent(p);
    const key = identityKey({ dev: id.dev, ino: id.ino, birthtimeNs: id.birth ?? 0n });
    const st = this.ops.lstat(p);
    if (kindOf(st) !== 'file' || identityKey(st) !== key) throw new TreeRefusal('the object at that name is not the one the creator reported (identity differs): not registered');
    this.register(p, key, 'file', 'creator-evidence');
  }

  /**
   * A deliberate rename of a registered object to an absent name (or, with
   * `replace`, over another registered object of the same kind, which is
   * destroyed by the rename). The registration moves only when the object
   * at the new name keeps the recorded identity.
   */
  rename(from: string, to: string, o: { replace?: boolean } = {}): void {
    this.requireParent(from);
    this.requireParent(to);
    const e = this.entries.get(this.key(from));
    if (e === undefined) throw new TreeRefusal('refused: only an object this test created can be renamed');
    const st = this.ops.lstat(from);
    if (kindOf(st) !== e.kind || identityKey(st) !== e.id) throw new TreeRefusal('refused: the object at that name is not the one this test created');
    let target: Entry | undefined;
    try {
      const ts = this.ops.lstat(to);
      target = this.entries.get(this.key(to));
      if (o.replace !== true || target === undefined || kindOf(ts) !== target.kind || identityKey(ts) !== target.id) throw new TreeRefusal('refused: the new name exists and is not a registered object this test replaces deliberately');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    this.ops.rename(from, to);
    const now = this.ops.lstat(to);
    if (identityKey(now) !== e.id) throw new TreeRefusal('the renamed object did not keep its identity: registration not moved');
    const P = this.rules.api;
    const fromK = this.key(from);
    if (target !== undefined) this.dropSubtree(this.key(to));
    const moves: [string, Entry][] = [];
    for (const [k, x] of this.entries) {
      if (k === fromK || k.startsWith(fromK + P.sep)) moves.push([k, x]);
    }
    for (const [k] of moves) this.entries.delete(k);
    for (const [, x] of moves) {
      const np = to + x.p.slice(from.length);
      this.entries.set(this.key(np), { ...x, p: np });
    }
  }

  private dropSubtree(k: string): void {
    const P = this.rules.api;
    for (const ok of [...this.entries.keys()]) if (ok === k || ok.startsWith(k + P.sep)) this.entries.delete(ok);
  }

  /** A test's own removal of a registered object (identity checked; one rmdir or unlink; a link as itself). */
  remove(p: string): void {
    this.requireParent(p);
    const e = this.entries.get(this.key(p));
    if (e === undefined) throw new TreeRefusal('refused: only an object this test created is removed');
    const st = this.ops.lstat(p);
    if (kindOf(st) !== e.kind || identityKey(st) !== e.id) throw new TreeRefusal('refused: the object at that name is not the one this test created');
    if (e.kind === 'dir') this.ops.rmdir(p);
    else this.ops.unlink(p);
    this.entries.delete(this.key(p));
  }

  /**
   * Wraps the journal store's file-system operations: a folder the store
   * makes (mkdir) and a file it opens with O_CREAT | O_EXCL are registered,
   * from the new folder and the creating descriptor, when their parent is
   * established. A plain O_CREAT open, an append or any other open is never
   * creation evidence. The store's own behaviour is unchanged (every call
   * is forwarded as made).
   */
  journalOps(base: JournalFsOps): JournalFsOps {
    return {
      ...base,
      mkdir: (p) => {
        base.mkdir(p);
        if (this.inside(p) && !sameP(this.rules, p, this.root) && this.establish(this.rules.api.dirname(p)) === null) {
          const st = this.ops.lstat(p);
          if (kindOf(st) === 'dir') this.register(p, identityKey(st), 'dir', 'mkdir');
        }
      },
      open: (p, flags, mode) => {
        const fd = base.open(p, flags, mode);
        if ((flags & C.O_CREAT) !== 0 && (flags & C.O_EXCL) !== 0 && this.inside(p) && !sameP(this.rules, p, this.root) && this.establish(this.rules.api.dirname(p)) === null) {
          this.register(p, identityKey(base.fstat(fd)), 'file', 'exclusive-open');
        }
        return fd;
      },
    };
  }

  /**
   * Removes only what this tree registered and can prove by kind and
   * identity, each right after its parent chain was re-established; returns
   * what was left. Never lists, never recurses, never follows a link.
   */
  dispose(): DisposeResult {
    const out: DisposeResult = { left: [], removed: [], notes: [...this.notes] };
    if (this.disposed) return out;
    this.disposed = true;
    LIVE.delete(this);
    const P = this.rules.api;
    const rootWhy = this.establish(this.root);
    if (rootWhy !== null) {
      out.left.push(`${this.rel(this.root)}: nothing inspected or removed beneath it: ${rootWhy}`);
      return out;
    }
    const depth = (p: string) => p.split(P.sep).length;
    const order = [...this.entries.values()].sort((a, b) => depth(b.p) - depth(a.p) || (a.p < b.p ? 1 : a.p > b.p ? -1 : 0));
    for (const e of order) {
      const why = this.establish(P.dirname(e.p));
      if (why !== null) {
        out.left.push(`${this.rel(e.p)}: not inspected: its parent is not established (${why})`);
        continue;
      }
      let st: fs.BigIntStats;
      try {
        st = this.ops.lstat(e.p);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') continue; // already removed by the test or the code under test
        out.left.push(`${this.rel(e.p)}: not inspected (${code ?? 'error'})`);
        continue;
      }
      const kind = kindOf(st);
      if (kind === 'unknown') {
        out.left.push(`${this.rel(e.p)}: not removed: unknown object type`);
        continue;
      }
      if (kind !== e.kind || identityKey(st) !== e.id) {
        out.left.push(`${this.rel(e.p)}: not removed: the object there is not the one this test created (${kind !== e.kind ? `a ${kind}, registered as a ${e.kind}` : 'identity differs'})`);
        continue;
      }
      if (kind === 'dir') {
        let real: string;
        try {
          real = this.ops.realpath(e.p);
        } catch (err) {
          out.left.push(`${this.rel(e.p)}: not removed: not resolved (${(err as NodeJS.ErrnoException).code ?? 'error'})`);
          continue;
        }
        if (!sameP(this.rules, real, e.p)) {
          out.left.push(`${this.rel(e.p)}: not removed: the folder resolves elsewhere (a redirecting reparse point lstat did not show)`);
          continue;
        }
      }
      try {
        if (kind === 'dir') this.ops.rmdir(e.p); // never recursive
        else this.ops.unlink(e.p); // a file, or a link as itself
        out.removed.push(this.rel(e.p));
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        out.left.push(`${this.rel(e.p)}: not removed (${code ?? 'error'}${code === 'ENOTEMPTY' || code === 'EEXIST' ? ': contains objects this test did not create' : ''})`);
      }
    }
    const again = this.establish(this.root);
    if (again !== null) {
      out.left.push(`${this.rel(this.root)}: not removed: ${again}`);
      return out;
    }
    try {
      this.ops.rmdir(this.root);
      out.removed.push(this.rel(this.root));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      out.left.push(`${this.rel(this.root)}: not removed (${code ?? 'error'}${code === 'ENOTEMPTY' || code === 'EEXIST' ? ': contains objects this test did not create' : ''})`);
    }
    return out;
  }

  /** dispose(), throwing when anything was left. Never use it in a `finally` (it would replace the original failure); use settle(). */
  disposeOrThrow(): void {
    const r = this.dispose();
    if (r.left.length > 0) throw new Error(`fixture objects left in place (not removed, inspect manually):\n  ${r.left.join('\n  ')}`);
  }

  /** dispose() for a `finally`: never throws; problems fail the file afterwards (file-level hook). */
  settle(): DisposeResult {
    let r: DisposeResult;
    try {
      r = this.dispose();
    } catch (e) {
      r = { left: [`${this.rel(this.root)}: teardown error (${(e as Error).message})`], removed: [], notes: [] };
    }
    DEFERRED.push(...r.left);
    return r;
  }
}

function bytes(d: string | Uint8Array): Uint8Array {
  return typeof d === 'string' ? Buffer.from(d, 'utf8') : d;
}

function sameP(rules: TreeRules, a: string, b: string): boolean {
  return rules.caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Defers cleanup problems found by another teardown (the simulated namespace's worlds) to the same file-level report. */
export function deferProblems(problems: string[]): void {
  DEFERRED.push(...problems);
}
