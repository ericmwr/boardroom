/**
 * S3.1 writer synchronization (Assignment 005B.3B; proposal sections 15.2,
 * 15.3, 15.6, 25).
 *
 * One exclusive writer per journal. The lock sits behind a small
 * interface so the transaction logic is independent of the mechanism:
 *   - FakeLockRegistry: an in-process fake that drives every interleaving
 *     and every error kind deterministically;
 *   - LinuxAbstractSocketLock: a Linux abstract-namespace Unix socket,
 *     released by the kernel when the holding process ends; no file is
 *     created (cloud multi-process tests only).
 * Since 005B.3D the production Windows named-pipe lock (proposal L1) is
 * implemented here (NamedPipeWriterLock) behind the same interface, with a
 * platform selection (productionWriterLock). Cloud tests exercise it only
 * through an injected NetApi; nothing in them establishes a Windows
 * guarantee: that needs S3-W22 to S3-W27.
 *
 * Acquisition is bounded: at most 10 attempts, 500 ms apart (about 5
 * seconds); no queue and no unbounded wait. "busy" means another writer
 * holds the lock; any other error is "unavailable" (squatted name or an
 * unexpected error). Readiness never acquires; it only probes presence.
 */
import net from 'node:net';

export type TryAcquire = { kind: 'acquired'; release: () => Promise<void> } | { kind: 'busy' } | { kind: 'error'; code: string };
/** Presence answer for readiness (section 25): only none, connected/active and busy are known answers. */
export type Presence = { kind: 'none' } | { kind: 'active' } | { kind: 'busy' } | { kind: 'error'; code: string };

export interface LockProvider {
  tryAcquire(): Promise<TryAcquire>;
  probe(): Promise<Presence>;
}

export const LOCK_ATTEMPTS = 10;
export const LOCK_INTERVAL_MS = 500;

export type BoundedAcquire =
  | { kind: 'held'; release: () => Promise<void>; attempts: number }
  | { kind: 'writer-busy'; attempts: number }
  | { kind: 'writer-lock-unavailable'; attempts: number; code: string };

/** T1: bounded acquisition. An error on any attempt stops at once as unavailable. A throw is an error too. */
export async function acquireBounded(lock: LockProvider, sleep: (ms: number) => Promise<void>, o: { attempts?: number; intervalMs?: number } = {}): Promise<BoundedAcquire> {
  const attempts = o.attempts ?? LOCK_ATTEMPTS;
  const interval = o.intervalMs ?? LOCK_INTERVAL_MS;
  for (let i = 1; i <= attempts; i++) {
    let r: TryAcquire;
    try {
      r = await lock.tryAcquire();
    } catch (e) {
      return { kind: 'writer-lock-unavailable', attempts: i, code: (e as NodeJS.ErrnoException).code ?? 'exception' };
    }
    if (r.kind === 'acquired') return { kind: 'held', release: r.release, attempts: i };
    if (r.kind === 'error') return { kind: 'writer-lock-unavailable', attempts: i, code: r.code };
    if (i < attempts) await sleep(interval);
  }
  return { kind: 'writer-busy', attempts };
}

// ---------------------------------------------------------------- in-process fake

export interface FakeLockFaults {
  /** Results returned (in order) instead of the normal tryAcquire behaviour. */
  acquire?: TryAcquire[];
  /** Results returned (in order) instead of the normal probe behaviour. */
  probe?: Presence[];
  /** Make release throw once (the transaction must still report and not hang). */
  releaseThrows?: boolean;
}

/** A named lock table shared by every provider created from one registry (one "machine"). */
export class FakeLockRegistry {
  private readonly holders = new Map<string, number>();
  private next = 1;
  readonly log: string[] = [];

  provider(name: string, faults: FakeLockFaults = {}): LockProvider {
    const self = this;
    const acquireQueue = [...(faults.acquire ?? [])];
    const probeQueue = [...(faults.probe ?? [])];
    let releaseThrows = faults.releaseThrows === true;
    return {
      async tryAcquire(): Promise<TryAcquire> {
        const injected = acquireQueue.shift();
        if (injected !== undefined) {
          self.log.push(`acquire:${injected.kind}`);
          return injected;
        }
        if (self.holders.has(name)) {
          self.log.push('acquire:busy');
          return { kind: 'busy' };
        }
        const token = self.next++;
        self.holders.set(name, token);
        self.log.push('acquire:acquired');
        return {
          kind: 'acquired',
          release: async () => {
            if (self.holders.get(name) === token) self.holders.delete(name);
            self.log.push('release');
            if (releaseThrows) {
              releaseThrows = false;
              throw new Error('injected release failure');
            }
          },
        };
      },
      async probe(): Promise<Presence> {
        const injected = probeQueue.shift();
        if (injected !== undefined) return injected;
        return self.holders.has(name) ? { kind: 'active' } : { kind: 'none' };
      },
    };
  }

  isHeld(name: string): boolean {
    return this.holders.has(name);
  }
}

// ---------------------------------------------------------------- socket-name locks (shared logic)

/** The parts of node:net the socket-name locks use (injected by cloud tests of the Windows lock). */
export interface NetApi {
  createServer(): net.Server;
  connect(o: { path: string }): net.Socket;
}
export const NODE_NET: NetApi = { createServer: () => net.createServer(), connect: (o) => net.connect(o) };

/**
 * One exclusive listener on a kernel-managed name (005B.3D refactor of the
 * 005B.3B abstract-socket lock, behaviour unchanged): a second listener on
 * the same name fails with EADDRINUSE (busy); the kernel releases the name
 * when the holding process ends, whatever the reason. The server accepts
 * no connection (maxConnections 0) and never reads one. Presence: a
 * connection means a holder exists; `noneCodes` mean none; any other error
 * is an error (readiness: UNCERTAIN).
 */
class SocketNameLock implements LockProvider {
  readonly address: string;
  private readonly netApi: NetApi;
  private readonly noneCodes: readonly string[];
  private readonly busyCodes: readonly string[];

  constructor(address: string, netApi: NetApi, o: { noneCodes: readonly string[]; busyCodes: readonly string[] }) {
    this.address = address;
    this.netApi = netApi;
    this.noneCodes = o.noneCodes;
    this.busyCodes = o.busyCodes;
  }

  tryAcquire(): Promise<TryAcquire> {
    return new Promise((resolve) => {
      let server: net.Server;
      try {
        server = this.netApi.createServer();
      } catch (e) {
        resolve({ kind: 'error', code: (e as NodeJS.ErrnoException).code ?? 'exception' });
        return;
      }
      server.maxConnections = 0;
      const onError = (e: NodeJS.ErrnoException): void => {
        resolve(e.code === 'EADDRINUSE' ? { kind: 'busy' } : { kind: 'error', code: e.code ?? 'error' });
      };
      server.once('error', onError);
      try {
        server.listen({ path: this.address }, () => {
          server.off('error', onError);
          server.on('error', () => undefined);
          resolve({
            kind: 'acquired',
            release: () => new Promise<void>((done) => server.close(() => done())),
          });
        });
      } catch (e) {
        resolve({ kind: 'error', code: (e as NodeJS.ErrnoException).code ?? 'exception' });
      }
    });
  }

  probe(): Promise<Presence> {
    return new Promise((resolve) => {
      let c: net.Socket;
      try {
        c = this.netApi.connect({ path: this.address });
      } catch (e) {
        resolve({ kind: 'error', code: (e as NodeJS.ErrnoException).code ?? 'exception' });
        return;
      }
      c.once('connect', () => {
        c.destroy();
        resolve({ kind: 'active' });
      });
      c.once('error', (e: NodeJS.ErrnoException) => {
        c.destroy();
        const code = e.code ?? 'error';
        resolve(this.noneCodes.includes(code) ? { kind: 'none' } : this.busyCodes.includes(code) ? { kind: 'busy' } : { kind: 'error', code });
      });
    });
  }
}

// ---------------------------------------------------------------- Linux abstract socket

const LOCK_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * Lock on a Linux abstract-namespace Unix socket (name starts with a NUL
 * byte, so nothing is created in the file system). Cloud multi-process
 * tests only; it proves nothing about Windows.
 */
export class LinuxAbstractSocketLock extends SocketNameLock {
  constructor(name: string, netApi: NetApi = NODE_NET) {
    if (process.platform !== 'linux') throw new Error('LinuxAbstractSocketLock is for Linux test hosts only');
    if (!LOCK_NAME.test(name)) throw new Error('lock name must be lowercase letters, digits and hyphens');
    super(`\0${name}`, netApi, { noneCodes: ['ECONNREFUSED', 'ENOENT'], busyCodes: [] });
  }
}

// ---------------------------------------------------------------- Windows named pipe (proposal L1)

const HEX64 = /^[0-9a-f]{64}$/;

/** The pipe's name part: fixed prefix plus 16 hex characters of the user SID digest (proposal 15.2). */
export function writerLockName(userSidDigest: string): string {
  if (!HEX64.test(userSidDigest)) throw new Error('writer lock name needs the 64-hex digest of the user SID');
  return `boardroom-workroot-writer-${userSidDigest.slice(0, 16)}`;
}

/** \\.\pipe\boardroom-workroot-writer-<16 hex>. */
export function writerPipePath(userSidDigest: string): string {
  return `\\\\.\\pipe\\${writerLockName(userSidDigest)}`;
}

/**
 * The production writer lock on Windows (proposal 15.2, L1; Architect:
 * provisionally accepted subject to native acceptance S3-W22 to S3-W27).
 * Node's net.Server.listen on a named-pipe path; a second listener fails
 * with EADDRINUSE [Assumption from libuv source: the first instance is
 * created with FILE_FLAG_FIRST_PIPE_INSTANCE; S3-W22]. Presence (readiness):
 * a connection, or ERROR_PIPE_BUSY (libuv EBUSY), means a writer holds it;
 * ENOENT (ERROR_FILE_NOT_FOUND) means none; anything else is an error.
 *
 * Squatting by another account is availability only: acquisition then
 * reports writer-lock-unavailable and nothing proceeds (proposal 15.2).
 *
 * In the cloud this class is exercised only with an injected NetApi;
 * nothing here establishes a Windows guarantee.
 */
export class NamedPipeWriterLock extends SocketNameLock {
  constructor(userSidDigest: string, netApi: NetApi = NODE_NET) {
    super(writerPipePath(userSidDigest), netApi, { noneCodes: ['ENOENT'], busyCodes: ['EBUSY'] });
  }
}

/**
 * One Boardroom process per attempt journal (011A): the same mechanism on its
 * own pipe name, so it never touches the work-root writer's lock.
 */
export class NamedPipeAttemptLock extends SocketNameLock {
  constructor(userSidDigest: string, netApi: NetApi = NODE_NET) {
    if (!HEX64.test(userSidDigest)) throw new Error('attempt lock name needs the 64-hex digest of the user SID');
    super(`\\\\.\\pipe\\boardroom-attempts-${userSidDigest.slice(0, 16)}`, netApi, { noneCodes: ['ENOENT'], busyCodes: ['EBUSY'] });
  }
}

/** Why no writer lock exists on this platform (readiness reports UNCERTAIN; a writer refuses). */
export class UnavailableWriterLock implements LockProvider {
  readonly code: string;
  constructor(code: string) {
    this.code = code;
  }
  async tryAcquire(): Promise<TryAcquire> {
    return { kind: 'error', code: this.code };
  }
  async probe(): Promise<Presence> {
    return { kind: 'error', code: this.code };
  }
}

/**
 * Platform selection (S3.3 platform abstraction): the named pipe on
 * Windows; on any other host there is no production writer lock. Linux
 * test hosts use LinuxAbstractSocketLock explicitly (tests only).
 */
export function productionWriterLock(platform: NodeJS.Platform, userSidDigest: string | null): LockProvider {
  if (platform !== 'win32') return new UnavailableWriterLock('no-production-lock-on-this-platform');
  if (userSidDigest === null || !HEX64.test(userSidDigest)) return new UnavailableWriterLock('user-unknown');
  return new NamedPipeWriterLock(userSidDigest);
}
