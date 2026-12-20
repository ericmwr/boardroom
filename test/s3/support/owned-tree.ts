/**
 * Proven-ownership lifecycle of cloud regression fixtures (Assignment
 * 005B.3F.3A, A-028-05).
 *
 * An OwnedTree is one fresh folder created exclusively by this process
 * (mkdtemp: a new random name under the host temporary folder, prefix
 * `br-`). Every object a test creates beneath it is recorded with its
 * identity (device, file ID and birth time where the host reports one) at
 * the moment it is created, by the test itself or by a recording wrapper
 * around the file-system operations the code under test receives.
 *
 * `dispose()` removes only recorded objects whose current identity equals
 * a recorded one, deepest first, one non-recursive `rmdir` or `unlink`
 * each, and the root last. It never lists a folder, never recurses, never
 * follows a link (a link is removed as itself), never changes a permission
 * or an attribute, and never matches by name or prefix. Anything else
 * (an object this test did not record, a replaced object, a removal that
 * fails) is left in place and reported; the caller fails the test, so a
 * lifecycle gap is visible instead of silently accumulating (the 20
 * `br-s3-s20-*` / `br-s3-s21-*` folders of Native Windows Regression Run 1
 * were left because those fixtures had no teardown at all).
 *
 * Host paths only: the simulated namespace of sim-namespace.ts uses an
 * OwnedTree as its backing storage and translates before calling here.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import type { JournalFsOps } from '../../../src/workroot/journal-file.ts';

export interface DisposeResult {
  /** Every object left in place, relative to the parent of the root, with the reason. */
  left: string[];
  /** Objects removed, in order (relative to the parent of the root). */
  removed: string[];
}

function identityKey(s: fs.BigIntStats): string {
  return `${s.dev}:${s.ino}:${s.birthtimeNs > 0n ? s.birthtimeNs : 0n}`;
}

const LIVE = new Set<OwnedTree>();

export class OwnedTree {
  /** The root, a real path on the host. */
  readonly root: string;
  private readonly records = new Map<string, Set<string>>();
  private disposed = false;

  private constructor(root: string) {
    this.root = root;
  }

  /** Creates the root exclusively (mkdtemp) under the host temporary folder. */
  static create(prefix: string): OwnedTree {
    // br-s3-* is the native suite's fixture namespace (stage E counts %TEMP%\br-s3-* as legacy fixtures): never a cloud test fixture.
    if (!/^br-[a-z0-9-]+-$/.test(prefix) || prefix.startsWith('br-s3-')) throw new Error(`fixture prefix ${JSON.stringify(prefix)} refused (br-<name>-, never br-s3-)`);
    const tmp = fs.realpathSync(os.tmpdir());
    const root = fs.mkdtempSync(path.join(tmp, prefix));
    const t = new OwnedTree(root);
    t.record(root);
    LIVE.add(t);
    return t;
  }

  /** Is the host path the root or beneath it (lexically)? */
  inside(p: string): boolean {
    return p === this.root || p.startsWith(this.root + path.sep);
  }

  private check(p: string): void {
    if (this.disposed) throw new Error('fixture already disposed');
    if (!path.isAbsolute(p) || path.normalize(p) !== p || !this.inside(p)) throw new Error(`not inside this test's fixture (refused): ${JSON.stringify(path.basename(p))}`);
  }

  /** Records the object now at `p` (just created by this test). */
  record(p: string): void {
    this.check(p);
    const key = identityKey(fs.lstatSync(p, { bigint: true }));
    let s = this.records.get(p);
    if (s === undefined) this.records.set(p, (s = new Set()));
    s.add(key);
  }

  /** A rename by this test: the recorded identities move with the object (and its descendants). */
  moved(from: string, to: string): void {
    this.check(from);
    this.check(to);
    const moves: [string, Set<string>][] = [];
    for (const [p, ids] of this.records) {
      if (p === from) moves.push([to, ids]);
      else if (p.startsWith(from + path.sep)) moves.push([to + p.slice(from.length), ids]);
    }
    for (const [p, ids] of moves) {
      let s = this.records.get(p);
      if (s === undefined) this.records.set(p, (s = new Set()));
      for (const k of ids) s.add(k);
    }
  }

  /** Non-recursive mkdir, recorded. */
  mkdir(p: string): void {
    this.check(p);
    fs.mkdirSync(p);
    this.record(p);
  }

  /** mkdir of every missing component from the root down to `p`, each recorded (never recursive). */
  mkdirChain(p: string): void {
    this.check(p);
    const parts = path.relative(this.root, p).split(path.sep).filter((x) => x.length > 0);
    let cur = this.root;
    for (const x of parts) {
      cur = path.join(cur, x);
      if (!fs.existsSync(cur)) this.mkdir(cur);
    }
  }

  /** writeFile (any flag), recorded when it created the file. */
  writeFile(p: string, data: string | Uint8Array, flag = 'w'): void {
    this.check(p);
    fs.writeFileSync(p, data, { flag });
    this.record(p);
  }

  /**
   * Wraps the journal store's file-system operations so that every folder
   * and file the code under test creates inside this fixture is recorded
   * at its creation (mkdir; open with O_CREAT).
   */
  journalOps(base: JournalFsOps): JournalFsOps {
    return {
      ...base,
      mkdir: (p) => {
        base.mkdir(p);
        if (this.inside(p)) this.record(p);
      },
      open: (p, flags, mode) => {
        const fd = base.open(p, flags, mode);
        if ((flags & fs.constants.O_CREAT) !== 0 && this.inside(p)) this.record(p);
        return fd;
      },
    };
  }

  /**
   * Removes only what this test recorded and can prove by identity; returns
   * what was left. Never lists, never recurses, never follows a link.
   */
  dispose(): DisposeResult {
    const out: DisposeResult = { left: [], removed: [] };
    if (this.disposed) return out;
    this.disposed = true;
    LIVE.delete(this);
    const base = path.dirname(this.root);
    const rel = (p: string) => path.relative(base, p).split(path.sep).join('/');
    const depth = (p: string) => p.split(path.sep).length;
    const order = [...this.records.keys()].sort((a, b) => depth(b) - depth(a) || (a < b ? 1 : a > b ? -1 : 0));
    for (const p of order) {
      let st: fs.BigIntStats;
      try {
        st = fs.lstatSync(p, { bigint: true });
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') continue; // already removed by the test or the code under test
        out.left.push(`${rel(p)}: not inspected (${code ?? 'error'})`);
        continue;
      }
      if (!this.records.get(p)!.has(identityKey(st))) {
        out.left.push(`${rel(p)}: not removed: the object there is not one this test created (identity differs)`);
        continue;
      }
      try {
        if (st.isDirectory()) fs.rmdirSync(p); // never recursive
        else fs.unlinkSync(p); // a file, or a link as itself
        out.removed.push(rel(p));
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        out.left.push(`${rel(p)}: not removed (${code ?? 'error'}${code === 'ENOTEMPTY' || code === 'EEXIST' ? ': contains objects this test did not record' : ''})`);
      }
    }
    return out;
  }

  /** dispose(), throwing when anything was left (the test then fails and names it). */
  disposeOrThrow(): void {
    const r = this.dispose();
    if (r.left.length > 0) throw new Error(`fixture objects left in place (not removed, inspect manually):\n  ${r.left.join('\n  ')}`);
  }
}

/**
 * Safety net for a test file: after all its tests (also failed ones),
 * disposes every tree still live and fails if anything was left.
 */
export function disposeLiveTreesAfterAll(): void {
  after(() => {
    const left: string[] = [];
    for (const t of [...LIVE]) left.push(...t.dispose().left);
    if (left.length > 0) throw new Error(`fixture objects left in place after the file's tests:\n  ${left.join('\n  ')}`);
  });
}
