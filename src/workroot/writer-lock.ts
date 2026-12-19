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
 * The production Windows named-pipe lock (proposal L1) is NOT implemented
 * here (005B.3D), and nothing in these tests establishes a Windows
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

// ---------------------------------------------------------------- Linux abstract socket

const LOCK_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * Lock on a Linux abstract-namespace Unix socket (name starts with a NUL
 * byte, so nothing is created in the file system). A second listener on
 * the same name fails with EADDRINUSE (busy). The kernel releases the name
 * when the holding process ends, whatever the reason. The server accepts
 * no connection (maxConnections 0) and never reads one.
 */
export class LinuxAbstractSocketLock implements LockProvider {
  readonly address: string;

  constructor(name: string) {
    if (process.platform !== 'linux') throw new Error('LinuxAbstractSocketLock is for Linux test hosts only');
    if (!LOCK_NAME.test(name)) throw new Error('lock name must be lowercase letters, digits and hyphens');
    this.address = `\0${name}`;
  }

  tryAcquire(): Promise<TryAcquire> {
    return new Promise((resolve) => {
      const server = net.createServer();
      server.maxConnections = 0;
      const onError = (e: NodeJS.ErrnoException): void => {
        resolve(e.code === 'EADDRINUSE' ? { kind: 'busy' } : { kind: 'error', code: e.code ?? 'error' });
      };
      server.once('error', onError);
      server.listen({ path: this.address }, () => {
        server.off('error', onError);
        server.on('error', () => undefined);
        resolve({
          kind: 'acquired',
          release: () => new Promise<void>((done) => server.close(() => done())),
        });
      });
    });
  }

  probe(): Promise<Presence> {
    return new Promise((resolve) => {
      const c = net.connect({ path: this.address });
      c.once('connect', () => {
        c.destroy();
        resolve({ kind: 'active' });
      });
      c.once('error', (e: NodeJS.ErrnoException) => {
        c.destroy();
        resolve(e.code === 'ECONNREFUSED' || e.code === 'ENOENT' ? { kind: 'none' } : { kind: 'error', code: e.code ?? 'error' });
      });
    });
  }
}
