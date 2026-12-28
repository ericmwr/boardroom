/**
 * Keeps the browser in step with the stored state (Assignment 013C, A-056-04).
 *
 * The event stream only says "read again". It can be interrupted, end for good
 * or fall silent without an error, and a read can fail at the very moment a
 * discussion ends. So no single event or read may matter:
 *   - reads are combined; a request during a read leads to one more read after it
 *   - a failed read is repeated until one succeeds
 *   - the server sends a sign of life every few seconds; without one the stream
 *     is opened again, and every opening leads to a read
 *   - while work is running the state is also read at a fixed interval
 * Reading never starts, resumes or repeats a discussion.
 *
 * No browser import, so the rules are tested without one (test/web).
 */

export type ReadResult = 'ok' | 'again' | 'stop';

export interface SyncDeps {
  /** Reads the stored state once: 'again' when it could not be read, 'stop' when reading again makes no sense. */
  read: () => Promise<ReadResult>;
  /** Opens the event stream; both callbacks may be called at any time until close(). */
  open: (on: { alive: () => void; news: () => void; lost: () => void }) => { close: () => void; ended: () => boolean };
  /** Whether a discussion or a provider's work has not ended yet. */
  working: () => boolean;
  connection: (state: 'live' | 'reconnecting') => void;
  now?: () => number;
  after?: (ms: number, f: () => void) => unknown;
  cancel?: (timer: unknown) => void;
}

export const SYNC = {
  /** Several events in a row lead to one read. */
  gatherMs: 60,
  retryMs: [500, 1000, 2000, 4000] as readonly number[],
  tickMs: 2_000,
  /** The server's sign of life comes every 10 s. */
  silentMs: 25_000,
  /** Reading interval while work is running, whatever the stream says. */
  pollMs: 5_000,
};

export class Sync {
  readonly #d: Required<SyncDeps>;
  #reading: Promise<void> | null = null;
  #wanted = false;
  #failures = 0;
  #timer: unknown = null;
  #dueAt = 0;
  #tick: unknown = null;
  #stream: ReturnType<SyncDeps['open']> | null = null;
  #aliveAt = 0;
  #readAt = 0;
  #closed = false;

  constructor(d: SyncDeps) {
    this.#d = { now: () => Date.now(), after: (ms, f) => setTimeout(f, ms), cancel: (t) => clearTimeout(t as ReturnType<typeof setTimeout>), ...d };
  }

  /** Reads now, or once more after the read that is running. Resolves after that read, successful or not. */
  refresh(): Promise<void> {
    if (this.#closed) return Promise.resolve();
    this.#wanted = true;
    return (this.#reading ??= this.#run());
  }

  /** Opens the stream and starts watching it. */
  start(): void {
    this.#connect();
    this.#watch();
  }

  /** The window is visible again or the network is back: do not trust what was last seen. */
  wake(): void {
    if (this.#closed || this.#stream === null) return;
    if (this.#stream.ended()) this.#connect();
    void this.refresh();
  }

  close(): void {
    this.#closed = true;
    this.#d.cancel(this.#timer);
    this.#d.cancel(this.#tick);
    this.#stream?.close();
    this.#stream = null;
  }

  async #run(): Promise<void> {
    try {
      while (this.#wanted && !this.#closed) {
        this.#wanted = false;
        const r = await this.#d.read().catch((): ReadResult => 'again');
        if (this.#closed) return;
        this.#readAt = this.#d.now();
        if (r === 'again') {
          this.#d.connection('reconnecting');
          this.#later(SYNC.retryMs[Math.min(this.#failures++, SYNC.retryMs.length - 1)]!);
          return;
        }
        this.#failures = 0;
        if (this.#stream !== null && !this.#stream.ended() && this.#d.now() - this.#aliveAt < SYNC.silentMs) this.#d.connection('live');
      }
    } finally {
      this.#reading = null; // in the same step as the last look at #wanted, so no request falls in between
    }
  }

  /** One planned read; the earliest wish wins. */
  #later(ms: number): void {
    const due = this.#d.now() + ms;
    if (this.#closed || (this.#timer !== null && this.#dueAt <= due)) return;
    this.#d.cancel(this.#timer);
    this.#dueAt = due;
    this.#timer = this.#d.after(ms, () => {
      this.#timer = null;
      void this.refresh();
    });
  }

  #connect(): void {
    this.#stream?.close();
    this.#aliveAt = this.#d.now();
    let mine: ReturnType<SyncDeps['open']> | null = null;
    const current = (): boolean => !this.#closed && (mine === null || mine === this.#stream);
    const alive = (): void => {
      if (!current()) return;
      this.#aliveAt = this.#d.now();
      if (this.#failures === 0) this.#d.connection('live');
    };
    mine = this.#d.open({
      alive,
      news: () => {
        alive();
        if (current()) this.#later(SYNC.gatherMs);
      },
      lost: () => {
        if (current()) this.#d.connection('reconnecting');
      },
    });
    this.#stream = mine;
  }

  #watch(): void {
    this.#tick = this.#d.after(SYNC.tickMs, () => {
      if (this.#closed) return;
      const now = this.#d.now();
      if (this.#stream === null || this.#stream.ended() || now - this.#aliveAt >= SYNC.silentMs) {
        this.#d.connection('reconnecting');
        this.#connect();
        this.#later(SYNC.gatherMs);
      } else if (this.#d.working() && now - this.#readAt >= SYNC.pollMs) void this.refresh();
      this.#watch();
    });
  }
}
