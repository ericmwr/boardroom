/**
 * Application instance lease (Assignment 007A, M3; resolves A-039-02).
 *
 * Only one application instance may own a database. An instance acquires the
 * lease BEFORE it constructs the coordinator, so restart recovery (which marks
 * running runs interrupted) only ever runs in the instance that owns the
 * database. A second instance that finds a live lease held by another instance
 * is refused and changes nothing; a lease whose expiry has passed belongs to an
 * instance that stopped without releasing it (crash, power loss), so it is
 * taken over and recovery then treats that instance's runs as interrupted.
 *
 * The owner renews the lease well inside its lifetime. Every coordinator
 * transaction calls assertHeld() inside the same IMMEDIATE transaction, so an
 * instance that lost its lease (for example after the computer slept past the
 * expiry and another instance took over) can never write again: SQLite's write
 * lock orders the takeover and the check.
 *
 * Pure database logic: no environment, no process, no network. The caller
 * supplies the clock and runs the renewal timer.
 */
import { randomUUID } from 'node:crypto';
import { type Db, transaction } from './db.ts';

export const DEFAULT_LEASE_TTL_MS = 15_000;

export class InstanceActiveError extends Error {
  readonly code = 'instance_active';
  readonly expiresAt: string;
  readonly label: string;
  readonly since: string;
  constructor(label: string, expiresAt: string, since: string) {
    super(`another Boardroom instance (${label}) owns this database; its lease expires at ${expiresAt} unless it renews`);
    this.label = label;
    this.expiresAt = expiresAt;
    this.since = since;
  }
}

/** What the browser application writes into its lease, so that a second start can name the first one (014B). */
export const instanceLabel = (port: number, pid: number): string => `browser application, port ${port}, process ${pid}`;

/** How to find and close exactly the Boardroom that holds the database. A label from an older version has no process number. */
export function runningInstanceText(e: InstanceActiveError): string[] {
  const m = /^browser application, port (\d{1,5})(?:, process (\d{1,10}))?$/.exec(e.label);
  const [port, pid] = [m?.[1], m?.[2]];
  return [
    'Boardroom is already running with this database. Nothing was changed.',
    `  Running since: ${new Date(e.since).toLocaleString()}`,
    ...(port === undefined ? [`  Started as: ${e.label}`] : [`  Address: http://127.0.0.1:${port}/`]),
    ...(pid === undefined ? [] : [`  Process number: ${pid} (node)`]),
    'To close it: go to the PowerShell window that shows this address and press Ctrl+C once. Then start again.',
    ...(pid === undefined ? [] : [
      `If you cannot find that window, check the number first:  Get-Process -Id ${pid}`,
      `Only if it says "node":  Stop-Process -Id ${pid}   (a discussion that is running then ends as interrupted)`,
    ]),
    `If it was closed abruptly, wait until ${new Date(e.expiresAt).toLocaleTimeString()} and start again. Do not close other programs.`,
  ];
}

export class LeaseLostError extends Error {
  readonly code = 'instance_lost';
  constructor() {
    super('this Boardroom instance no longer owns the database (another instance took over); nothing was changed');
  }
}

interface LeaseRow { holder: string; label: string; acquired_at: string; heartbeat_at: string; expires_at: string }

export interface InstanceLease {
  readonly holder: string;
  readonly ttlMs: number;
  /** True when the previous lease had expired and was taken over (the previous instance stopped without releasing). */
  readonly tookOver: boolean;
  /** Extends the lease. Throws LeaseLostError when another instance holds it now. */
  renew(): void;
  /** Throws LeaseLostError unless this instance holds the lease. Call inside an open transaction. */
  assertHeld(): void;
  /** Gives the lease up (graceful shutdown). Does nothing if another instance holds it. */
  release(): void;
}

function readLease(db: Db): LeaseRow | undefined {
  return db.prepare('SELECT holder, label, acquired_at, heartbeat_at, expires_at FROM app_instance WHERE slot = 1').get() as LeaseRow | undefined;
}

export function acquireInstanceLease(db: Db, opts: { label: string; ttlMs?: number; now?: () => Date }): InstanceLease {
  const ttlMs = opts.ttlMs ?? DEFAULT_LEASE_TTL_MS;
  if (!Number.isInteger(ttlMs) || ttlMs < 1000) throw new Error('lease lifetime must be at least 1000 ms');
  const now = opts.now ?? (() => new Date());
  const holder = `inst_${randomUUID().replace(/-/g, '')}`;
  const tookOver = transaction(db, () => {
    const t = now();
    const row = readLease(db);
    if (row !== undefined && Date.parse(row.expires_at) > t.getTime()) throw new InstanceActiveError(row.label, row.expires_at, row.acquired_at);
    const expires = new Date(t.getTime() + ttlMs).toISOString();
    db.prepare(
      `INSERT INTO app_instance (slot, holder, label, acquired_at, heartbeat_at, expires_at) VALUES (1, ?, ?, ?, ?, ?)
       ON CONFLICT (slot) DO UPDATE SET holder = excluded.holder, label = excluded.label, acquired_at = excluded.acquired_at,
         heartbeat_at = excluded.heartbeat_at, expires_at = excluded.expires_at`,
    ).run(holder, opts.label, t.toISOString(), t.toISOString(), expires);
    return row !== undefined;
  });

  const assertHeld = (): void => {
    if (readLease(db)?.holder !== holder) throw new LeaseLostError();
  };
  return {
    holder,
    ttlMs,
    tookOver,
    assertHeld,
    renew(): void {
      transaction(db, () => {
        assertHeld();
        const t = now();
        db.prepare('UPDATE app_instance SET heartbeat_at = ?, expires_at = ? WHERE slot = 1 AND holder = ?').run(t.toISOString(), new Date(t.getTime() + ttlMs).toISOString(), holder);
      });
    },
    release(): void {
      transaction(db, () => {
        db.prepare('DELETE FROM app_instance WHERE slot = 1 AND holder = ?').run(holder);
      });
    },
  };
}
