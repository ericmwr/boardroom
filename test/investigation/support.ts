/** Support of the investigation tests (Assignment 016D-1). Everything is invented; no provider and no real project is involved. */
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { type Db, openDatabase } from '../../src/app/db.ts';
import { type InvestigationLimits, LIMITS } from '../../src/investigation/limits.ts';
import { newSecret, Reader, type ReaderOptions } from '../../src/investigation/reader.ts';
import { begin, launched, recordSending, sendingGiven } from '../../src/investigation/records.ts';
import { digestOf, type FileFact, identityOf, type LeftOut } from '../../src/projects/inspect.ts';
import { NO_SETTINGS } from '../../src/projects/rules.ts';
import { SnapshotStore } from '../../src/projects/snapshot-store.ts';

export const sha = (t: string | Buffer): string => createHash('sha256').update(t).digest('hex');
export const projectId = (): string => `proj_${randomBytes(16).toString('hex')}`;

/** Stores the texts exactly as given, without the screening that a capture does, so a missed secret can be tested. */
export function storeOf(files: Record<string, string>, o: { project?: string; source?: string; leftOut?: LeftOut[]; file?: string } = {}): SnapshotStore {
  const all = Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, text]): { fact: FileFact; text: string } => ({ fact: { path, size: Buffer.byteLength(text), hash: sha(text), lines: text.split('\n').length - (text.endsWith('\n') ? 1 : 0), withheld: [] }, text }));
  const facts = all.map((f) => f.fact);
  const store = SnapshotStore.open(o.file ?? ':memory:', o.project ?? projectId(), { create: true });
  addSnapshot(store, all, facts, o.source ?? 'bakery', o.leftOut ?? []);
  return store;
}
function addSnapshot(store: SnapshotStore, all: { fact: FileFact; text: string }[], facts: FileFact[], source: string, leftOut: LeftOut[]): void {
  const identity = identityOf(source, NO_SETTINGS, facts);
  const n = store.begin({ source, settings: NO_SETTINGS, identity, digest: digestOf(identity, facts, leftOut), files: facts.length, textBytes: facts.reduce((s, f) => s + f.size, 0), listed: facts.length + leftOut.length, withheld: 0 }, '2026-12-30T08:00:00.000Z');
  store.add(n, all);
  store.finish(n, leftOut);
}

export const FILES: Record<string, string> = {
  'README.md': '# Bakery\n\nStatus: Accepted\n\nBread and cakes.\n',
  'docs/old.md': '# Old plan\n\n- **Status:** Superseded by plan 2\n',
  'docs/idea.md': '# Idea\n\nStatus: Proposed\n',
  'docs/notes.txt': 'No status here.\n',
  'src/oven.ts': '// The oven takes 40 loaves.\nexport const OVEN = 40;\nexport const trays = (n: number) => Math.ceil(n / OVEN);\n',
  'src/shop/order.ts': "import { trays } from '../oven.ts';\nexport const plan = (n: number) => trays(n);\n",
};

export function activeProject(db: Db, id: string, name = 'Bakery'): void {
  db.prepare("INSERT INTO projects (id, name, state, created_at) VALUES (?, ?, 'active', '2026-12-30T08:00:00.000Z')").run(id, name);
}
export const given = (db: Db, id: string, provider: 'claude' | 'codex' | 'grok' = 'claude', action: 'given' | 'withdrawn' = 'given'): number => recordSending(db, { projectId: id, provider, action, wording: 'Test wording', at: '2026-12-30T08:00:00.000Z' });

export interface Reply { status: number; text: string; isError: boolean | null; json: Record<string, unknown> | null }

/** One raw request to an address. */
export function request(url: string, o: { body?: string | Buffer; headers?: Record<string, string>; method?: string; path?: string } = {}): Promise<Reply> {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const q = http.request({ host: u.hostname, port: u.port, path: o.path ?? u.pathname, method: o.method ?? 'POST', agent: false, headers: { 'content-type': 'application/json', ...o.headers } }, (s) => {
      const parts: Buffer[] = [];
      s.on('data', (c: Buffer) => parts.push(c));
      s.on('error', reject);
      s.on('end', () => {
        const raw = Buffer.concat(parts).toString('utf8');
        let json: Record<string, unknown> | null = null;
        try {
          json = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          // no JSON
        }
        const r = json?.result as { content?: { text: string }[]; isError?: boolean } | undefined;
        resolve({ status: s.statusCode ?? 0, text: r?.content?.[0]?.text ?? raw, isError: r?.isError ?? null, json });
      });
    });
    q.on('error', reject);
    q.end(o.body);
  });
}

export interface Bench {
  db: Db;
  store: SnapshotStore;
  project: string;
  id: string;
  secret: string;
  reader: Reader;
  fatal: string[];
  clock: { now: number };
  rpc: (method: string, params?: unknown, headers?: Record<string, string>) => Promise<Reply>;
  call: (tool: string, args?: unknown, headers?: Record<string, string>) => Promise<Reply>;
  close: () => Promise<void>;
}

/** A running investigation with a cleared Reader, without any program. */
export async function bench(o: { files?: Record<string, string>; store?: SnapshotStore; limits?: Partial<InvestigationLimits>; clear?: boolean; toolCheckMs?: number; db?: Db; reader?: Partial<ReaderOptions>; launch?: boolean } = {}): Promise<Bench> {
  const db = o.db ?? openDatabase(':memory:');
  const project = projectId();
  const store = o.store ?? storeOf(o.files ?? FILES, { project });
  const limits = { ...LIMITS, ...o.limits };
  activeProject(db, project, `Bakery ${project.slice(5, 11)}`);
  given(db, project);
  const secret = newSecret();
  const snapshot = store.get(1)!;
  const clock = { now: Date.parse('2026-12-30T09:00:00.000Z') };
  const id = begin(db, {
    projectId: project, snapshotNumber: 1, snapshotIdentity: snapshot.identity, sendingId: sendingGiven(db, project, 'claude')!, provider: 'claude', model: 'claude-test-model-1', question: 'How?', approvalText: 'text', approvedAt: new Date(clock.now).toISOString(), limits, secretSha256: sha(secret),
  });
  if (o.launch !== false) launched(db, id, new Date(clock.now));
  const fatal: string[] = [];
  const reader = await Reader.start({ db, investigationId: id, context: { store, snapshot, mark: 'BR-READER-0123456789abcdef01234567', limits }, now: () => new Date(clock.now), onFatal: (c) => void fatal.push(c), ...(o.toolCheckMs !== undefined ? { toolCheckMs: o.toolCheckMs } : {}), ...o.reader }, sha(secret));
  if (o.clear !== false) reader.clear();
  let n = 0;
  const rpc: Bench['rpc'] = (method, params, headers = {}) => request(reader.url, { body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, ...(params !== undefined ? { params } : {}) }), headers: { authorization: `Bearer ${secret}`, ...headers } });
  return {
    db, store, project, id, secret, reader, fatal, clock, rpc,
    call: (tool, args, headers) => rpc('tools/call', { name: tool, ...(args !== undefined ? { arguments: args } : {}) }, headers),
    close: async () => {
      await reader.close();
      store.close();
      if (o.db === undefined) db.close();
    },
  };
}
