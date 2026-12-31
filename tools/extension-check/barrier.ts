/**
 * The only way out that the started program is told about (Assignment
 * 016D-1E): a listener on 127.0.0.1 named as its proxy. It refuses everything,
 * passes nothing on and counts the tries in fixed groups. An address is
 * never kept. A program that ignores the proxy is not seen here; that is why the
 * check also needs a PC without a network connection (`outsideAddresses`).
 */
import net from 'node:net';
import os from 'node:os';
import type { AddressInfo } from 'node:net';

export const GROUPS = ['anthropic', 'downloads', 'other', 'unreadable'] as const;
export type Tries = Record<(typeof GROUPS)[number], number>;

export function groupOf(firstLine: string): keyof Tries {
  const m = /^[A-Z]{3,10} (?:https?:\/\/)?(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::\d{1,5})?(?:\/\S*)? HTTP\/1\.[01]$/.exec(firstLine);
  if (m === null) return 'unreadable';
  const host = m[1]!.toLowerCase();
  const below = (...d: string[]): boolean => d.some((x) => host === x || host.endsWith(`.${x}`));
  if (below('anthropic.com', 'claude.ai', 'claude.com')) return 'anthropic';
  return below('github.com', 'githubusercontent.com', 'npmjs.org', 'googleapis.com') ? 'downloads' : 'other';
}

export class Barrier {
  readonly tries: Tries = { anthropic: 0, downloads: 0, other: 0, unreadable: 0 };
  readonly #server: net.Server;
  readonly #open = new Set<net.Socket>();
  port = 0;

  private constructor() {
    this.#server = net.createServer((s) => this.#refuse(s));
  }

  static async start(): Promise<Barrier> {
    const b = new Barrier();
    await new Promise<void>((ok, no) => b.#server.once('error', no).listen({ host: '127.0.0.1', port: 0, exclusive: true }, ok));
    b.port = (b.#server.address() as AddressInfo).port;
    return b;
  }

  #refuse(s: net.Socket): void {
    this.#open.add(s);
    let text = '';
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      const nl = text.indexOf('\r\n');
      const g = groupOf(nl < 0 ? '' : text.slice(0, nl));
      this.tries[g] = Math.min(this.tries[g] + 1, 999);
      s.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    };
    s.setTimeout(2_000, () => {
      finish();
      s.destroy();
    });
    s.on('error', () => undefined);
    s.on('data', (c: Buffer) => {
      if (done) return;
      text += c.toString('latin1');
      if (text.includes('\r\n') || text.length > 2_048) finish();
    });
    s.on('close', () => {
      finish();
      this.#open.delete(s);
    });
  }

  async close(): Promise<void> {
    for (const s of this.#open) s.destroy();
    await new Promise<void>((r) => this.#server.close(() => r()));
  }
}

/**
 * Addresses of this PC through which something outside could be reached. The
 * virtual switch of Windows itself (`vEthernet (...)`) is not one: it only
 * reaches further through another connection.
 */
export function outsideAddresses(all: ReturnType<typeof os.networkInterfaces> = os.networkInterfaces()): number {
  return Object.entries(all).filter(([name]) => !name.startsWith('vEthernet (')).flatMap(([, a]) => a ?? []).filter((a) => !a.internal && !/^(?:169\.254\.|fe[89ab])/i.test(a.address)).length;
}
