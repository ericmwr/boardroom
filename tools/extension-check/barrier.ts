/**
 * The only way out that the started program is told about (Assignment
 * 016D-1E): a listener on 127.0.0.1 named as its proxy. It refuses everything,
 * passes nothing on and counts the tries in fixed groups. An address is
 * never kept. A program that ignores the proxy is not seen here; that is why the
 * check also needs a disconnected PC (`networkProblem`).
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

/** Why the PC does not count as disconnected; null: only its own loopback address is in use. */
export type NetworkProblem = 'network-connected' | 'virtual-switch-in-use' | 'network-unknown';

/**
 * Disconnected means: no address but the PC's own loopback addresses. Windows
 * reports addresses only for adapters that are in use; `internal` is set from
 * the adapter type, not from a name (A-102-01).
 *
 * There is no exception. A Hyper-V switch can be internal or lead outside, and
 * nothing readable here proves which: neither its name, nor its address, nor its
 * hardware address. So it refuses too, with its own word, because it can stay
 * after the cable is out. The name decides about that word only, never about
 * going on. An automatic address (169.254, fe80) refuses as well: its adapter is
 * in use and can get another address at any moment.
 *
 * This is a look at one moment. It proves nothing about the time between two looks.
 */
export function networkProblem(read: () => ReturnType<typeof os.networkInterfaces> = os.networkInterfaces): NetworkProblem | null {
  let all: [string, os.NetworkInterfaceInfo][];
  try {
    all = Object.entries(read()).flatMap(([name, list]) => (list ?? []).map((a): [string, os.NetworkInterfaceInfo] => [name, a]));
  } catch {
    return 'network-unknown';
  }
  const others = all.filter(([, a]) => a.internal !== true);
  if (others.length > 0) return others.every(([name]) => /^vEthernet\b/i.test(name)) ? 'virtual-switch-in-use' : 'network-connected';
  return all.length > 0 ? null : 'network-unknown'; // a PC always has its loopback address; nothing at all is no answer
}

/** What the owner can do; no adapter is named. */
export const NETWORK_ADVICE: Readonly<Record<NetworkProblem, string>> = {
  'network-connected': 'An adapter is in use. Aeroplane mode on, network cable and phone out, VPN off. If it stays, a virtual adapter (VPN, virtual machine, Docker) is in use: see the procedure.',
  'virtual-switch-in-use': 'Only adapters named vEthernet are in use. This check cannot tell whether such a switch leads outside, so it does not go on. Switch them off for the check: see the procedure.',
  'network-unknown': 'Windows gave no usable answer about its adapters. Stop and send these lines.',
};
