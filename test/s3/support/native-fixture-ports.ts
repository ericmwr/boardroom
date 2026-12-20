/**
 * POSIX ports for the cloud simulations of the S3 native fixture boundary
 * and cleanup (s22, s23; Assignment 005B.3E). Real folders under a
 * disposable test folder stand in for %TEMP%; the probe's second detection
 * (attributes) and the owner/access facts are simulated, and every fault
 * can be injected per path. EC-2 only: nothing here proves Windows
 * behaviour.
 *
 * 005B.3F.3A (A-028-01): the ports speak only SIMULATED POSIX paths
 * (sim-namespace.ts, under /br-sim); the real backing storage is a host
 * folder the code under test never sees. `/` and `/br-sim` are virtual
 * folders answered here; a host path (on Windows `C:\...`) reaching these
 * ports is a namespace leak (ESIMLEAK) that fails the test on every host.
 * Path arithmetic on simulated paths uses path.posix only.
 */
import fs from 'node:fs';
import nodePath from 'node:path';
import type { AttributeFact, BoundaryPorts, SecurityFact, StatFact } from '../../native-s3/support/boundary.ts';
import type { LinkFact, RemovePorts } from '../../native-s3/support/cleanup.ts';
import type { ContainerPorts, InventoryPorts, PrivateCreation } from '../../native-s3/support/container.ts';
import { HELPER_VERSION, type HelperReady, type HelperResult } from '../../../src/workroot/helper-protocol.ts';
import { hostOf, isSimForm, SimWorld, sfs, virtualStat, where } from './sim-namespace.ts';

const path = nodePath.posix;

export const USER = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
export const OTHER = 'S-1-5-21-1111111111-2222222222-3333333333-1002';
export const TOKEN = { userSid: USER, groupSids: ['S-1-5-32-545', 'S-1-5-11', 'S-1-1-0'], elevated: false };
export const PRIVATE_SDDL = `O:${USER}D:PAI(A;OICI;FA;;;${USER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
export const SHARED_SDDL = `O:${USER}D:PAI(A;OICI;FA;;;${USER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)`;
export const FOREIGN_SDDL = `O:${OTHER}D:PAI(A;OICI;FA;;;${OTHER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;

export function statFact(p: string): StatFact {
  const w = where(p);
  const s = w.kind === 'virtual' ? virtualStat(w.ino) : fs.lstatSync(hostOf(p, 'lstat'), { bigint: true });
  const kind: StatFact['kind'] = s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other';
  return { kind, identity: { dev: s.dev, ino: s.ino, birth: s.birthtimeNs > 0n ? s.birthtimeNs : null } };
}

export function errno(code: string): NodeJS.ErrnoException {
  const e = new Error(`${code}: simulated`) as NodeJS.ErrnoException;
  e.code = code;
  return e;
}

const WORLD_OF = new Map<string, SimWorld>();

/**
 * A disposable stand-in for %TEMP%: the SIMULATED path of a fresh world
 * (`/br-sim/br-s3sim-*`, never br-s3-*), backed by a fresh host folder.
 */
export function fakeTemp(): string {
  const w = SimWorld.create();
  WORLD_OF.set(w.root, w);
  return w.root;
}

/**
 * Test teardown (005B.3F.3A, A-028-05; 005B.3F.3B, A-028-06/07): removes
 * only the objects the world registered with creation evidence, proven by
 * kind and identity beneath re-established parents, deepest first, one
 * non-recursive removal each. Never throws (it runs in a `finally`): a leak
 * or anything left is returned and fails the file afterwards.
 */
export function removeTemp(p: string): string[] {
  const w = WORLD_OF.get(p);
  if (w === undefined) return [`${JSON.stringify(p)}: not a simulation world root (refused)`];
  WORLD_OF.delete(p);
  return w.dispose();
}

export interface PortFaults {
  /** Paths whose probe attributes report a reparse point. */
  reparse: Set<string>;
  /** Paths whose probe attributes report NO reparse point even for a link (detections disagree). */
  noReparse: Set<string>;
  /** Paths whose probe attributes cannot be read (null). */
  noAttributes: Set<string>;
  /** 005B.3F.2A: paths the probe reports as plain directories whatever they are (only lstat can detect them). */
  plainByProbe: Set<string>;
  /** Owner / access list per path (default PRIVATE_SDDL). */
  sddl: Map<string, string | null>;
  /** lstat throws this code for these paths. */
  lstatError: Map<string, string>;
  /** realpath returns this for these paths. */
  realpathOverride: Map<string, string>;
  /** mkdir throws this code for these paths. */
  mkdirError: Map<string, string>;
  /** Link facts (A-025-04): the reparse type reported for a path (default: 'junction' for a POSIX directory symlink, the stand-in, else 'none'). */
  linkType: Map<string, LinkFact['type']>;
  /** Paths whose link facts cannot be read (null). */
  noLinkFacts: Set<string>;
  /** Link target reported for a path instead of readlink's. */
  linkTarget: Map<string, string | null>;
  token: typeof TOKEN | null;
  env: Record<string, string | undefined>;
  suffix: () => string;
}

export function faults(): PortFaults {
  let n = 0;
  return {
    reparse: new Set(),
    noReparse: new Set(),
    noAttributes: new Set(),
    plainByProbe: new Set(),
    sddl: new Map(),
    lstatError: new Map(),
    realpathOverride: new Map(),
    mkdirError: new Map(),
    linkType: new Map(),
    noLinkFacts: new Set(),
    linkTarget: new Map(),
    token: TOKEN,
    env: {},
    suffix: () => `sim${String(++n).padStart(3, '0')}${'x'.repeat(18)}`,
  };
}

/**
 * Every call the ports received, in order (the cleanup spy). Since
 * 005B.3F.2A (A-027-01) a probe answer records `plain` (directory, not a
 * reparse point; null when no answer) and an lstat records the `kind` it
 * returned (or the error code), so the parent-first trace can be checked.
 */
export type Call = { op: string; path: string; plain?: boolean | null; kind?: string };

export function posixPorts(temp: string, f: PortFaults, calls: Call[] = []): BoundaryPorts & RemovePorts {
  const own = (p: string): AttributeFact | null => {
    if (f.noAttributes.has(p)) return null;
    if (f.plainByProbe.has(p)) return { directory: true, reparsePoint: false };
    if (!isSimForm(p)) return null; // the probe answers nothing for a path outside the simulated namespace
    try {
      const w = where(p);
      const s = w.kind === 'virtual' ? virtualStat(w.ino) : fs.lstatSync(hostOf(p, 'probe'));
      return { directory: s.isDirectory(), reparsePoint: !f.noReparse.has(p) && (s.isSymbolicLink() || f.reparse.has(p)) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESIMLEAK') throw e;
      return null;
    }
  };
  /** The probe tree (fs-guard.ts): a node is read only when every ancestor was established as a plain directory. */
  const underPlain = (p: string): boolean => {
    let cur = path.dirname(p);
    const up: string[] = [];
    while (cur !== path.dirname(cur)) {
      up.unshift(cur);
      cur = path.dirname(cur);
    }
    up.unshift(cur);
    if (p === cur) return true;
    return up.every((a) => {
      const x = own(a);
      return x !== null && x.directory && !x.reparsePoint;
    });
  };
  const attr = (p: string): AttributeFact | null => (underPlain(p) ? own(p) : null);
  return {
    platform: 'posix',
    tmpdir: () => temp,
    env: (n) => f.env[n],
    realpath: (p) => {
      calls.push({ op: 'realpath', path: p });
      return f.realpathOverride.get(p) ?? sfs.realpathSync(p);
    },
    lstat: (p) => {
      const c = f.lstatError.get(p);
      if (c !== undefined) {
        calls.push({ op: 'lstat', path: p, kind: c });
        throw errno(c);
      }
      let st: StatFact;
      try {
        st = statFact(p);
      } catch (e) {
        calls.push({ op: 'lstat', path: p, kind: (e as NodeJS.ErrnoException).code ?? 'error' });
        throw e;
      }
      calls.push({ op: 'lstat', path: p, kind: st.kind });
      return st;
    },
    attributes: async (ps) => {
      const out = ps.map(attr);
      ps.forEach((p, i) => calls.push({ op: 'attributes', path: p, plain: out[i] === null ? null : out[i]!.directory && !out[i]!.reparsePoint }));
      return out;
    },
    security: async (ps) => {
      for (const p of ps) calls.push({ op: 'security', path: p });
      return ps.map((p): SecurityFact | null => (underPlain(p) ? { sddl: f.sddl.has(p) ? f.sddl.get(p)! : PRIVATE_SDDL, token: f.token } : null));
    },
    mkdir: (p) => {
      calls.push({ op: 'mkdir', path: p });
      const c = f.mkdirError.get(p);
      if (c !== undefined) throw errno(c);
      sfs.mkdirSync(p); // never recursive; recorded for the proven-ownership teardown
    },
    randomSuffix: () => f.suffix(),
    linkFacts: async (ps) => {
      for (const p of ps) calls.push({ op: 'linkFacts', path: p });
      return ps.map((p): LinkFact | null => {
        if (f.noLinkFacts.has(p)) return null;
        let target: string | null;
        let isLink = false;
        try {
          isLink = sfs.lstatSync(p).isSymbolicLink();
          target = isLink ? sfs.readlinkSync(p) : null;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'ESIMLEAK') throw e;
          return null;
        }
        if (f.linkTarget.has(p)) target = f.linkTarget.get(p)!;
        return { type: f.linkType.get(p) ?? (isLink ? 'junction' : 'none'), target };
      });
    },
    rmdir: (p) => {
      calls.push({ op: 'rmdir', path: p });
      // Windows RemoveDirectoryW removes a directory junction itself (never its target); POSIX rmdir
      // refuses a directory symlink with ENOTDIR, so the simulation removes the link entry the same way.
      if (sfs.lstatSync(p).isSymbolicLink()) sfs.unlinkSync(p);
      else sfs.rmdirSync(p); // never recursive
    },
    unlink: (p) => {
      calls.push({ op: 'unlink', path: p });
      sfs.unlinkSync(p);
    },
  };
}

// ---------------------------------------------------------------- design R (005B.3F.2)

/** What the simulated test-variant helper does for one private creation (default: create, report, verify ok). */
export type SimHelperMode = 'create' | 'not-started' | 'interrupted' | 'interrupted-after-create' | 'refused-exists' | 'unverifiable' | 'verify-failed' | 'replace-after' | 'dirty-exchange';

export interface ContainerSim {
  /** The known-folder answer (default: the same Local). */
  known: string | null | undefined;
  /** Mode per target basename prefix ('br-s3-' or 'b-'), or per exact path. */
  mode: Map<string, SimHelperMode>;
  /** Every private creation requested: target and the chain it was authorized with. */
  requests: { target: string; chain: number }[];
  /** Runs before the helper's creation (e.g. to replace the container). */
  before?: (target: string) => void;
  /** A-027-03: changes the raw exchange after the simulated helper acted (contradictory evidence). */
  tamper?: (run: PrivateCreation, target: string) => PrivateCreation;
}

export function containerSim(): ContainerSim {
  return { known: undefined, mode: new Map(), requests: [] };
}

const FILETIME_UNIX_EPOCH = 116444736000000000n;

/** A helper-style identity of the object at `p` (volume serial = dev, file ID = ino, FILETIME from birth). */
export function helperIdentityOf(p: string): { volumeSerial: string; fileId: string; creationTime: string } {
  const s = fs.lstatSync(hostOf(p, 'identity'), { bigint: true });
  return { volumeSerial: s.dev.toString(16), fileId: s.ino.toString(16), creationTime: (s.birthtimeNs / 100n + FILETIME_UNIX_EPOCH).toString() };
}

/** The simulated helper's process ID (the process the simulated wrapper "started"). */
export const SIM_HELPER_PID = 4242;

/** A ready line of the simulated test variant, created one minute before now (never later than what it creates). */
export function simReady(): HelperReady {
  return { pid: SIM_HELPER_PID, creationTime: ((BigInt(Date.now() - 60_000) * 10_000n) + FILETIME_UNIX_EPOCH).toString(), variant: 'test', helper: HELPER_VERSION };
}

/**
 * ContainerPorts over posixPorts: LOCALAPPDATA comes from f.env, the
 * known-folder answer from sim.known, and private creation is a simulated
 * helper (a plain mkdir plus a protocol-shaped raw exchange: ready line,
 * result with the authorized ancestor chain, exit 0, clean streams). EC-2
 * only.
 */
export function posixContainerPorts(local: string, f: PortFaults, sim: ContainerSim, calls: Call[] = []): ContainerPorts & RemovePorts {
  if (!('LOCALAPPDATA' in f.env)) f.env.LOCALAPPDATA = local;
  const base = posixPorts(local, f, calls);
  const clean = (result: HelperResult | null, extra: Partial<PrivateCreation> = {}): PrivateCreation => ({ started: true, blocked: null, pid: SIM_HELPER_PID, ready: simReady(), result, violation: null, exitCode: 0, completion: 'clean', ...extra });
  return {
    ...base,
    knownLocal: async () => (sim.known === undefined ? local : sim.known),
    createPrivate: async (target, chain): Promise<PrivateCreation> => {
      sim.requests.push({ target, chain: chain.length });
      calls.push({ op: 'createPrivate', path: target });
      const name = path.basename(target);
      const mode = sim.mode.get(target) ?? sim.mode.get(name.startsWith('br-s3-') ? 'br-s3-' : 'b-') ?? 'create';
      const out = (r: PrivateCreation): PrivateCreation => (sim.tamper === undefined ? r : sim.tamper(r, target));
      sim.before?.(target);
      if (mode === 'not-started') return out({ started: false, blocked: 'N10 blocked (simulated)', pid: null, ready: null, result: null, violation: null, exitCode: null, completion: 'not-run' });
      if (mode === 'refused-exists') return out(clean({ outcome: 'refused', reason: 'exists', win32: 183 }));
      if (mode === 'interrupted') return out(clean(null, { violation: 'no result line (simulated)', exitCode: null }));
      sfs.mkdirSync(target);
      if (mode === 'interrupted-after-create') return out(clean(null, { violation: 'helper ended without a result (simulated)', exitCode: null }));
      if (mode === 'unverifiable') return out(clean({ outcome: 'created-unverifiable', win32: 5 }));
      const identity = helperIdentityOf(target);
      if (mode === 'replace-after') {
        sfs.rmdirSync(target);
        sfs.mkdirSync(target);
      }
      const result: HelperResult = { outcome: 'created', identity, ancestorIdentities: [...chain], linkCount: 1, verify: mode === 'verify-failed' ? 'extra-entry' : 'ok', sddl: PRIVATE_SDDL, sddlDigest: 'x' };
      return out(clean(result, mode === 'dirty-exchange' ? { completion: 'violation: stderr output (simulated)' } : {}));
    },
  };
}

// ---------------------------------------------------------------- guarded inventory (005B.3F.2A, A-027-02)

/** One simulated Windows folder of a fake inventory world. */
export interface FakeWinNode {
  /** lstat kind (default dir). */
  kind?: StatFact['kind'];
  /** The probe reports a reparse point (any type, also an unknown one). */
  reparse?: boolean;
  /** The probe has no answer for it. */
  noAttr?: boolean;
  /** The probe reports a plain directory whatever lstat says (only Node's lstat detects it). */
  probePlain?: boolean;
  /** lstat throws this code. */
  lstatError?: string;
  /** File ID (default: a stable number per path). */
  id?: bigint;
  /** Entries a listing returns. */
  entries?: string[];
  /** readdir throws this code. */
  readdirError?: string;
  /** realpath answer (default: the path itself). */
  realpath?: string;
}

/**
 * Read-only inventory ports over a simulated set of Windows paths (EC-2):
 * the probe is emulated as the real probe tree (a node is answered only
 * when every ancestor is a plain directory), every call is recorded with
 * its result for the parent-first trace check.
 */
export function fakeWinInventory(nodes: Record<string, FakeWinNode>, o: { env: string | undefined; known: string | null; temp: string }, calls: Call[] = []): InventoryPorts {
  const ids = new Map<string, bigint>();
  const idOf = (p: string) => {
    const n = nodes[p]!;
    if (n.id !== undefined) return n.id;
    if (!ids.has(p)) ids.set(p, BigInt(ids.size + 100));
    return ids.get(p)!;
  };
  const own = (p: string): AttributeFact | null => {
    const n = nodes[p];
    if (n === undefined || n.noAttr === true) return null;
    if (n.probePlain === true) return { directory: true, reparsePoint: false };
    return { directory: (n.kind ?? 'dir') === 'dir' || n.kind === 'link', reparsePoint: n.reparse === true || n.kind === 'link' };
  };
  const ancestorsPlain = (p: string): boolean => {
    let cur = path.win32.dirname(p);
    if (cur === p) return true;
    for (;;) {
      const a = own(cur);
      if (a === null || !a.directory || a.reparsePoint) return false;
      const up = path.win32.dirname(cur);
      if (up === cur) return true;
      cur = up;
    }
  };
  return {
    platform: 'win32',
    env: (n) => (n === 'LOCALAPPDATA' ? o.env : undefined),
    tmpdir: () => o.temp,
    knownLocal: async () => o.known,
    realpath: (p) => {
      calls.push({ op: 'realpath', path: p });
      return nodes[p]?.realpath ?? p;
    },
    lstat: (p) => {
      const n = nodes[p];
      const err = n === undefined ? 'ENOENT' : n.lstatError;
      if (err !== undefined) {
        calls.push({ op: 'lstat', path: p, kind: err });
        throw errno(err);
      }
      const kind = n!.kind ?? 'dir';
      calls.push({ op: 'lstat', path: p, kind });
      return { kind, identity: { dev: 7n, ino: idOf(p), birth: null } };
    },
    attributes: async (ps) => {
      const out = ps.map((p) => (ancestorsPlain(p) ? own(p) : null));
      ps.forEach((p, i) => calls.push({ op: 'attributes', path: p, plain: out[i] === null ? null : out[i]!.directory && !out[i]!.reparsePoint }));
      return out;
    },
    readdir: (p) => {
      calls.push({ op: 'readdir', path: p });
      const n = nodes[p];
      if (n?.readdirError !== undefined) throw errno(n.readdirError);
      return [...(n?.entries ?? [])];
    },
  };
}

/** Every component of a Windows path as plain folders (a helper for fakeWinInventory worlds). */
export function winChain(p: string, extra: FakeWinNode = {}): Record<string, FakeWinNode> {
  const out: Record<string, FakeWinNode> = {};
  let cur = p;
  for (;;) {
    out[cur] = {};
    const up = path.win32.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  out[p] = extra;
  return out;
}

/**
 * A-027-01 trace check: every inspection of a path happened only after
 * each of its proper ancestors had passed both detections (the latest probe
 * answer plain AND the latest lstat a directory); resolving or listing a
 * path also needs the path itself to have passed. Probe calls themselves
 * are exempt (the probe tree is parent first by construction, emulated by
 * these ports). Returns the violations (empty when parent first).
 */
export function parentFirstViolations(calls: readonly Call[], platform: 'win32' | 'posix' = 'posix'): string[] {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const fold = (s: string) => (platform === 'win32' ? s.toLowerCase() : s);
  const probe = new Map<string, boolean>();
  const lst = new Map<string, boolean>();
  const passed = (p: string) => probe.get(fold(p)) === true && lst.get(fold(p)) === true;
  const ancestors = (p: string): string[] => {
    const out: string[] = [];
    let cur = P.dirname(p);
    if (cur === p) return out;
    for (;;) {
      out.push(cur);
      const up = P.dirname(cur);
      if (up === cur) return out;
      cur = up;
    }
  };
  const bad: string[] = [];
  for (const c of calls) {
    if (c.op === 'attributes') {
      probe.set(fold(c.path), c.plain === true);
      continue;
    }
    if (c.op === 'security' || c.op === 'linkFacts') continue;
    const needSelf = c.op === 'realpath' || c.op === 'readdir';
    const missing = [...ancestors(c.path), ...(needSelf ? [c.path] : [])].filter((a) => !passed(a));
    if (missing.length > 0) bad.push(`${c.op} ${c.path} before ${missing.map((m) => (probe.get(fold(m)) !== true ? `probe(${m})` : `lstat(${m})`)).join(', ')}`);
    if (c.op === 'lstat') lst.set(fold(c.path), c.kind === 'dir');
  }
  return bad;
}
