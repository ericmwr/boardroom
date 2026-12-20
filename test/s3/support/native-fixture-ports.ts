/**
 * POSIX ports for the cloud simulations of the S3 native fixture boundary
 * and cleanup (s22, s23; Assignment 005B.3E). Real folders under a
 * disposable test folder stand in for %TEMP%; the probe's second detection
 * (attributes) and the owner/access facts are simulated, and every fault
 * can be injected per path. EC-2 only: nothing here proves Windows
 * behaviour.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AttributeFact, BoundaryPorts, SecurityFact, StatFact } from '../../native-s3/support/boundary.ts';
import type { LinkFact, RemovePorts } from '../../native-s3/support/cleanup.ts';
import { removeFixtureSafely } from '../../readiness/helpers.ts';

export const USER = 'S-1-5-21-1111111111-2222222222-3333333333-1001';
export const OTHER = 'S-1-5-21-1111111111-2222222222-3333333333-1002';
export const TOKEN = { userSid: USER, groupSids: ['S-1-5-32-545', 'S-1-5-11', 'S-1-1-0'], elevated: false };
export const PRIVATE_SDDL = `O:${USER}D:PAI(A;OICI;FA;;;${USER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;
export const SHARED_SDDL = `O:${USER}D:PAI(A;OICI;FA;;;${USER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)`;
export const FOREIGN_SDDL = `O:${OTHER}D:PAI(A;OICI;FA;;;${OTHER})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;

export function statFact(p: string): StatFact {
  const s = fs.lstatSync(p, { bigint: true });
  const kind: StatFact['kind'] = s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other';
  return { kind, identity: { dev: s.dev, ino: s.ino, birth: s.birthtimeNs > 0n ? s.birthtimeNs : null } };
}

export function errno(code: string): NodeJS.ErrnoException {
  const e = new Error(`${code}: simulated`) as NodeJS.ErrnoException;
  e.code = code;
  return e;
}

/** A disposable stand-in for %TEMP% (named br-s3sim-*, never br-s3-*), removed with removeFixtureSafely. */
export function fakeTemp(): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'br-s3sim-')));
}

/** Test teardown: the shared safe remover (never recursive, never through a link). */
export function removeTemp(p: string): void {
  const r = removeFixtureSafely(p, { parent: path.dirname(p) });
  if (!r.removed) throw new Error(`simulation folder left: ${r.left.map((l) => l.reason).join('; ')}`);
}

export interface PortFaults {
  /** Paths whose probe attributes report a reparse point. */
  reparse: Set<string>;
  /** Paths whose probe attributes report NO reparse point even for a link (detections disagree). */
  noReparse: Set<string>;
  /** Paths whose probe attributes cannot be read (null). */
  noAttributes: Set<string>;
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

/** Every call the ports received, in order (the cleanup spy). */
export type Call = { op: string; path: string };

export function posixPorts(temp: string, f: PortFaults, calls: Call[] = []): BoundaryPorts & RemovePorts {
  const attr = (p: string): AttributeFact | null => {
    if (f.noAttributes.has(p)) return null;
    try {
      const s = fs.lstatSync(p);
      return { directory: s.isDirectory(), reparsePoint: !f.noReparse.has(p) && (s.isSymbolicLink() || f.reparse.has(p)) };
    } catch {
      return null;
    }
  };
  return {
    platform: 'posix',
    tmpdir: () => temp,
    env: (n) => f.env[n],
    realpath: (p) => {
      calls.push({ op: 'realpath', path: p });
      return f.realpathOverride.get(p) ?? fs.realpathSync(p);
    },
    lstat: (p) => {
      calls.push({ op: 'lstat', path: p });
      const c = f.lstatError.get(p);
      if (c !== undefined) throw errno(c);
      return statFact(p);
    },
    attributes: async (ps) => {
      for (const p of ps) calls.push({ op: 'attributes', path: p });
      return ps.map(attr);
    },
    security: async (ps) => {
      for (const p of ps) calls.push({ op: 'security', path: p });
      return ps.map((p): SecurityFact => ({ sddl: f.sddl.has(p) ? f.sddl.get(p)! : PRIVATE_SDDL, token: f.token }));
    },
    mkdir: (p) => {
      calls.push({ op: 'mkdir', path: p });
      const c = f.mkdirError.get(p);
      if (c !== undefined) throw errno(c);
      fs.mkdirSync(p); // never recursive
    },
    randomSuffix: () => f.suffix(),
    linkFacts: async (ps) => {
      for (const p of ps) calls.push({ op: 'linkFacts', path: p });
      return ps.map((p): LinkFact | null => {
        if (f.noLinkFacts.has(p)) return null;
        let target: string | null;
        let isLink = false;
        try {
          isLink = fs.lstatSync(p).isSymbolicLink();
          target = isLink ? fs.readlinkSync(p) : null;
        } catch {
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
      if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p);
      else fs.rmdirSync(p); // never recursive
    },
    unlink: (p) => {
      calls.push({ op: 'unlink', path: p });
      fs.unlinkSync(p);
    },
  };
}
