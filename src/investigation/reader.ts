/**
 * The Reader (Assignment 016D-1; specification 0.4, RDR-2 to RDR-6; ADR-014):
 * a small server on 127.0.0.1 that answers one investigation of one provider
 * about one snapshot. It speaks the part of the Model Context Protocol
 * (JSON-RPC over HTTP POST) that a program needs to list and use five tools.
 *
 * It has its own port, route and secret. It shares nothing with the browser's
 * server: no cookie, no route, no address. It can not start anything, write a
 * project file or open a connection.
 *
 * Order of every use of a tool: checks -> work on the snapshot -> one
 * transaction with the checks again, the ledger row and the counting -> the
 * reply. A row that can not be written releases nothing (RDR-6).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Db, transaction } from '../app/db.ts';
import { canonicalJson, READER_SERVER, READER_TOOLS, type ReaderTool } from '../m0/claude-investigation.ts';
import { StoreDamaged } from '../projects/snapshot-store.ts';
import { sha256Hex } from '../workroot/journal-schema.ts';
import { MAX_CALLS, MAX_REQUEST_BYTES, MAX_WAITING, MAX_WRONG_SECRETS, TOOL_CHECK_MS } from './limits.ts';
import { callAllowed, delivered, insertCall, type Place } from './records.ts';
import { listTools, runTool, type ToolContext, ToolRefusal, validArguments } from './tools.ts';

export const READER_PATH = '/reader';
/** Handshake versions with the same few messages. A program that knows newer ones falls back to one of these. */
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;

export const LIMIT_TEXT = 'Limit reached. Answer now with what you have, and name what is missing.';
const REFUSALS: Readonly<Record<string, string>> = {
  'step-limit': LIMIT_TEXT,
  'text-limit': LIMIT_TEXT,
  'invalid-parameters': 'The parameters do not have the described form.',
  'unknown-tool': 'There is no such tool.',
  'tools-not-checked': 'The list of your tools could not be checked in time, so nothing is given.',
};
const ENDED_TEXT = 'This investigation has ended. Nothing more is given.';

/** Reasons that end the investigation and still get their row. */
const RECORDED: ReadonlySet<string> = new Set(['sending-withdrawn', 'project-not-available']);

/** Counts only; no text, no path, no address. */
export interface ReaderCounts {
  requests: number;
  /** Not a use of a tool: wrong host, origin, path, method or form. */
  refusedRequests: number;
  wrongSecrets: number;
  /** Requests after the end. */
  late: number;
  answered: number;
  refusedCalls: number;
}

export interface ReaderOptions {
  db: Db;
  investigationId: string;
  /** Without cancelled: the Reader decides that itself. */
  context: Omit<ToolContext, 'cancelled'>;
  now?: () => Date;
  /** The investigation can not go on: a fixed code. Called once. */
  onFatal: (code: string) => void;
  toolCheckMs?: number;
}

export const newSecret = (): string => randomBytes(32).toString('base64url');
const hashOf = (s: string): Buffer => createHash('sha256').update(s, 'utf8').digest();

type Rpc = { id: string | number; method: string; params: unknown };

export class Reader {
  readonly #o: ReaderOptions;
  readonly #secretHash: Buffer;
  readonly #server: http.Server;
  readonly #now: () => Date;
  readonly counts: ReaderCounts = { requests: 0, refusedRequests: 0, wrongSecrets: 0, late: 0, answered: 0, refusedCalls: 0 };
  #ended = false;
  #fatal = false;
  #limitReached = false;
  #waiting = 0;
  #last: Promise<unknown> = Promise.resolve();
  #cleared = false;
  #clear: () => void = () => undefined;
  readonly #clearance: Promise<void>;
  #host = '';

  private constructor(o: ReaderOptions, secretSha256: string) {
    this.#o = o;
    this.#secretHash = Buffer.from(secretSha256, 'hex');
    this.#now = o.now ?? (() => new Date());
    this.#clearance = new Promise((r) => (this.#clear = r));
    this.#server = http.createServer({ requestTimeout: 15_000, headersTimeout: 5_000, maxHeaderSize: 16 * 1024 }, (q, s) => void this.#handle(q, s));
    this.#server.maxConnections = 32;
    // Never the address, never a header: a broken request is only counted.
    this.#server.on('clientError', (_e, socket) => {
      this.counts.refusedRequests++;
      socket.destroy();
    });
  }

  /** Listens on 127.0.0.1 with a port that the system chooses. The caller keeps the secret; the Reader gets only its hash. */
  static async start(o: ReaderOptions, secretSha256: string): Promise<Reader> {
    const r = new Reader(o, secretSha256);
    await new Promise<void>((resolve, reject) => {
      r.#server.once('error', reject);
      r.#server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, resolve);
    });
    r.#host = `127.0.0.1:${(r.#server.address() as AddressInfo).port}`;
    return r;
  }

  get url(): string {
    return `http://${this.#host}${READER_PATH}`;
  }
  get limitReached(): boolean {
    return this.#limitReached;
  }
  get ended(): boolean {
    return this.#ended;
  }

  /** The program's own first report showed exactly the Reader's tools. Until then no project text is given. */
  clear(): void {
    this.#cleared = true;
    this.#clear();
  }
  /** From now on every request is refused and counted. Synchronous: Stop calls this before anything else (BUD-4). */
  end(): void {
    this.#ended = true;
    this.#clear();
  }
  /** After the program has gone: the port is given back. */
  async close(): Promise<void> {
    this.end();
    const closed = new Promise<void>((r) => this.#server.close(() => r()));
    this.#server.closeAllConnections();
    await closed;
    await this.#last.catch(() => undefined);
  }

  #stop(code: string): void {
    this.end();
    if (this.#fatal) return;
    this.#fatal = true;
    this.#o.onFatal(code);
  }

  async #handle(q: http.IncomingMessage, s: http.ServerResponse): Promise<void> {
    this.counts.requests++;
    s.on('error', () => undefined);
    const refuse = (status: number, headers: Record<string, string> = {}): void => {
      this.counts.refusedRequests++;
      s.writeHead(status, { 'content-length': '0', connection: 'close', ...headers }).end();
      q.resume();
    };
    if (this.#ended) {
      this.counts.late++;
      return refuse(403);
    }
    if (q.socket.remoteAddress !== '127.0.0.1' || q.headers.host !== this.#host || q.headers.origin !== undefined) return refuse(403);
    if (q.url !== READER_PATH) return refuse(404);
    if (!this.#secretOk(q.headers.authorization)) {
      // 403, not 401: nobody can sign in here, and a program must not try to.
      this.counts.wrongSecrets++;
      refuse(403);
      if (this.counts.wrongSecrets >= MAX_WRONG_SECRETS) this.#stop('wrong-secret');
      return;
    }
    if (q.method !== 'POST') return refuse(405, { allow: 'POST' });
    if (!/^application\/json\s*(?:;|$)/i.test(q.headers['content-type'] ?? '')) return refuse(415);
    const body = await this.#body(q);
    if (body === null) return refuse(413);
    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      return refuse(400);
    }
    // One message for each request; lists of messages are not accepted.
    if (typeof message !== 'object' || message === null || Array.isArray(message)) return refuse(400);
    const m = message as Record<string, unknown>;
    if (m.jsonrpc !== '2.0' || typeof m.method !== 'string') return refuse(400);
    if (m.id === undefined) {
      s.writeHead(202, { 'content-length': '0' }).end(); // a notice such as "ready"; nothing follows from it
      return;
    }
    if (!(typeof m.id === 'string' && m.id.length <= 200) && !Number.isSafeInteger(m.id)) return refuse(400);
    await this.#answer({ id: m.id as string | number, method: m.method, params: m.params }, s);
  }

  #secretOk(header: string | undefined): boolean {
    const given = header !== undefined && header.length <= 200 && header.startsWith('Bearer ') ? header.slice(7) : '';
    return timingSafeEqual(hashOf(given), this.#secretHash);
  }

  #body(q: http.IncomingMessage): Promise<string | null> {
    return new Promise((resolve) => {
      if (Number(q.headers['content-length'] ?? 0) > MAX_REQUEST_BYTES) return resolve(null);
      const parts: Buffer[] = [];
      let size = 0;
      q.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_REQUEST_BYTES) resolve(null);
        else parts.push(c);
      });
      q.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
      q.on('close', () => resolve(null));
      q.on('error', () => resolve(null));
    });
  }

  #send(s: http.ServerResponse, message: object, sent?: () => void): void {
    if (s.destroyed) return;
    if (sent !== undefined) s.once('finish', sent);
    const text = JSON.stringify({ jsonrpc: '2.0', ...message });
    s.writeHead(200, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)), 'cache-control': 'no-store' }).end(text);
  }

  async #answer(r: Rpc, s: http.ServerResponse): Promise<void> {
    const params = (typeof r.params === 'object' && r.params !== null ? r.params : {}) as Record<string, unknown>;
    switch (r.method) {
      case 'initialize': {
        const asked = VERSIONS.find((v) => v === params.protocolVersion) ?? VERSIONS[0];
        return this.#send(s, { id: r.id, result: { protocolVersion: asked, capabilities: { tools: {} }, serverInfo: { name: READER_SERVER, version: '1' } } });
      }
      case 'ping':
        return this.#send(s, { id: r.id, result: {} });
      case 'tools/list':
        return this.#send(s, { id: r.id, result: { tools: listTools() } });
      case 'tools/call':
        return this.#inTurn(() => this.#call(r.id, params, s));
      default:
        return this.#send(s, { id: r.id, error: { code: -32601, message: 'Method not found' } });
    }
  }

  /** Calls that arrive together are answered one after the other. */
  async #inTurn(f: () => Promise<void>): Promise<void> {
    if (this.#waiting >= MAX_WAITING) return this.#stop('too-many-calls');
    this.#waiting++;
    const mine = this.#last.then(f, f);
    this.#last = mine.catch(() => undefined);
    try {
      await mine;
    } finally {
      this.#waiting--;
    }
  }

  async #call(id: string | number, params: Record<string, unknown>, s: http.ServerResponse): Promise<void> {
    const reply = (text: string, isError: boolean, sent?: () => void): void => this.#send(s, { id, result: { content: [{ type: 'text', text }], isError } }, sent);
    if (!this.#cleared && !this.#ended) {
      let t: NodeJS.Timeout | undefined;
      await Promise.race([this.#clearance, new Promise<void>((r) => (t = setTimeout(r, this.#o.toolCheckMs ?? TOOL_CHECK_MS)))]);
      clearTimeout(t);
    }
    if (this.#ended) {
      this.counts.late++;
      return reply(ENDED_TEXT, true);
    }
    const { db, investigationId } = this.#o;
    const tool = READER_TOOLS.find((t) => t === params.name) ?? null;
    const raw = canonicalJson(params.arguments ?? {});
    const asked = { tool: tool ?? '(unknown)', arguments: raw.length <= 2000 ? raw : JSON.stringify({ tooLong: raw.length }), argumentsSha256: sha256Hex(raw) };
    try {
      let refusal: { code: string; message: string } | null = null;
      let done: { text: string; places: Place[] } = { text: '', places: [] };
      const no = (code: string, message = REFUSALS[code] ?? ENDED_TEXT): void => void (refusal ??= { code, message });
      const before = callAllowed(db, investigationId, this.#now());
      if (!before.decision.ok) no(before.decision.refusal);
      else if (!this.#cleared) no('tools-not-checked');
      else if (tool === null) no('unknown-tool');
      else {
        const args = validArguments(tool, params.arguments ?? {});
        if (args === null) no('invalid-parameters');
        else {
          const c = this.#o.context;
          // The snapshot is still the approved one (SNP-6); its texts are checked against their hashes when they are read.
          if (c.store.get(c.snapshot.number)?.identity !== c.snapshot.identity) throw new StoreDamaged('identity');
          try {
            done = await runTool({ ...c, cancelled: () => this.#ended }, tool as ReaderTool, args);
          } catch (e) {
            if (!(e instanceof ToolRefusal)) throw e;
            no(e.code, e.message);
          }
        }
      }
      // Ended while the snapshot was read: nothing was recorded, so nothing is released.
      if (this.#ended) {
        this.counts.late++;
        return reply(ENDED_TEXT, true);
      }
      const at = this.#now();
      const w = transaction(db, () => {
        const a = callAllowed(db, investigationId, at);
        const bytes = Buffer.byteLength(done.text, 'utf8');
        if (!a.decision.ok) {
          // Without a running investigation there is no ledger to write to.
          if (a.decision.fatal && !RECORDED.has(a.decision.refusal)) return { number: null, refusal: a.decision.refusal, message: ENDED_TEXT, fatal: true };
          refusal = { code: a.decision.refusal, message: REFUSALS[a.decision.refusal] ?? ENDED_TEXT };
        } else if (refusal === null && a.released + bytes > a.row!.limits.textBytes) refusal = { code: 'text-limit', message: LIMIT_TEXT };
        const r = refusal as { code: string; message: string } | null;
        const text = r?.message ?? done.text;
        insertCall(db, investigationId, a.calls + 1, at.toISOString(), { ...asked, places: r === null ? done.places : [], contentSha256: sha256Hex(text), bytes: Buffer.byteLength(text, 'utf8'), refusal: r?.code ?? null });
        return { number: a.calls + 1, refusal: r?.code ?? null, message: text, fatal: !a.decision.ok && a.decision.fatal };
      });
      if (w.fatal) {
        this.counts.refusedCalls++;
        this.#stop(w.refusal!);
        return reply(w.message, true, w.number === null ? undefined : () => this.#confirm(w.number!));
      }
      if (w.refusal !== null) this.counts.refusedCalls++;
      else this.counts.answered++;
      if (w.refusal === 'step-limit' || w.refusal === 'text-limit') this.#limitReached = true;
      reply(w.message, w.refusal !== null, () => this.#confirm(w.number!));
      if (w.refusal === 'tools-not-checked') this.#stop('tools-not-checked');
      else if (w.number! >= MAX_CALLS) this.#stop('too-many-calls');
    } catch (e) {
      // The store is damaged or the ledger can not be written: nothing is released.
      this.counts.refusedCalls++;
      this.#stop(e instanceof StoreDamaged ? 'snapshot-damaged' : 'ledger-failed');
      reply(ENDED_TEXT, true);
    }
  }

  #confirm(number: number): void {
    try {
      delivered(this.#o.db, this.#o.investigationId, number, this.#now().toISOString());
    } catch {
      // The row stays "not confirmed"; that is the careful reading.
    }
  }
}
