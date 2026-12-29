/**
 * Support of the project tests (Assignment 016C). Everything is invented: the
 * "bakery planner", a simulated Windows profile in a temporary folder, the
 * emulated permission probe and a simulated answer to the question for file
 * attributes. No real project, provider or Windows result is involved.
 */
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, type Db } from '../../src/app/db.ts';
import type { ProjectResult, ProjectView } from '../../src/projects/api-types.ts';
import type { FileFact, Inspection } from '../../src/projects/inspect.ts';
import { inspect } from '../../src/projects/inspect.ts';
import { type Limits, NO_SETTINGS, type ScopeSettings } from '../../src/projects/rules.ts';
import { ProjectService } from '../../src/projects/service.ts';
import { NODE_SOURCE_FS, openSource, type PlaceContext, type SourceFs, type SourceIo } from '../../src/projects/source.ts';
import { createProjectStorage, type ProjectStorage, type StorageOptions } from '../../src/projects/storage.ts';
import type { AttributeSource } from '../../src/projects/windows-lister.ts';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { FakeLockRegistry } from '../../src/workroot/writer-lock.ts';
import { emulatedProbe, type FakeWindows, fakeWindows, type MockProbe, SDDL_A, SDDL_B, SDDL_HOME, type SecurityFixtureOptions, TOKEN, writeFile } from '../readiness/helpers.ts';

export const HOST = process.platform;

/** Invented values in the form of secrets. They open nothing. */
export const PLANTED = {
  token: `ghp_${'Zq8Lw3'.repeat(6)}`,
  password: 'Kuchen-4711-Geheim',
  key: 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSj',
} as const;

/** An ordinary small project with everything a snapshot has to recognize. */
export function bakery(root: string): string {
  const f = (p: string, c: string | Buffer): string => writeFile(path.join(root, ...p.split('/')), c);
  f('README.md', '# Bakery planner\n\nPlans how much bread to bake.\n');
  f('package.json', '{\n  "name": "bakery-planner",\n  "version": "1.0.0"\n}\n');
  f('package-lock.json', '{ "lockfileVersion": 3 }\n');
  f('src/orders.ts', 'export interface Order {\n  bread: string;\n  loaves: number;\n}\n');
  f('src/oven/plan.ts', '// The oven takes 40 loaves.\nexport const OVEN = 40;\nexport function trays(loaves: number): number {\n  return Math.ceil(loaves / OVEN);\n}\n');
  f('src/config.ts', `export const region = 'north';\nexport const password = '${PLANTED.password}';\nexport const port = 8080;\n`);
  f('docs/decisions/0001-one-oven.md', '# One oven\n\nWe use one oven because the second one is broken.\n');
  f('docs/bäcker.md', 'Größe der Bleche: 40 × 60\r\nZweite Zeile\r\n');
  f('.env', `DATABASE_PASSWORD=${PLANTED.password}\n`);
  f('.env.example', 'DATABASE_PASSWORD=\n');
  f('keys/server.pem', `-----BEGIN PRIVATE KEY-----\n${PLANTED.key}\n-----END PRIVATE KEY-----\n`);
  f('data/orders.sqlite', 'SQLite format 3\0 invented');
  f('data/export.txt', Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(60)]));
  f('node_modules/left-pad/index.js', 'module.exports = 1;\n');
  f('dist/app.js', 'built\n');
  f('.git/config', '[remote "origin"]\n  url = https://example.invalid/x.git\n');
  f('.gitignore', 'notes/\n*.log\n!keep.log\n');
  f('notes/private.md', 'Not for the snapshot\n');
  f('debug.log', 'ignored\n');
  f('keep.log', 'kept\n');
  f('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  f('blob.txt', Buffer.from([1, 0, 2, 0, 3]));
  f('old.txt', Buffer.from('Gr\xf6\xdfe der Bleche\n', 'latin1'));
  return root;
}

export interface AttributeWorld {
  source: AttributeSource;
  /** Extra attribute bits by absolute path. */
  extra: Map<string, number>;
  /** Paths whose question is not answered. */
  silent: Set<string>;
  asked: string[];
  /** Entries asked again directly before their use. */
  fresh: string[];
  opened: number;
  closed: number;
}

/** Answers like the Windows helper, from the real (temporary) files. */
export function attributeWorld(): AttributeWorld {
  const w: AttributeWorld = { extra: new Map(), silent: new Set(), asked: [], fresh: [], opened: 0, closed: 0, source: undefined as unknown as AttributeSource };
  const of = (p: string): number | null => {
    if (w.silent.has(p)) return null;
    const st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (st === undefined) return null;
    return (st.isSymbolicLink() ? 0x400 : st.isDirectory() ? 0x10 : 0x20) | (w.extra.get(p) ?? 0);
  };
  w.source = {
    volume: async () => ({ type: 'Fixed', format: 'NTFS' }),
    // Like Windows: "recall on open" is shown by a listing only.
    attributes: async (p) => (w.asked.push(p), ((a) => (a === null ? null : a & ~0x40000))(of(p))),
    entry: async (p) => (w.fresh.push(p), of(p)),
    list: async (p, max) => {
      w.asked.push(p);
      const a = of(p);
      if (a === null || (a & 0x410) !== 0x10) return null;
      const names = fs.readdirSync(p);
      if (names.length > max) return 'too-many';
      return names.map((name) => ({ name, attributes: of(path.join(p, name)) ?? 0x20 }));
    },
    close: () => void w.closed++,
  };
  return w;
}

/** Read-only file access that remembers what was opened and can act at that moment. */
export function watchedFs(o: { onOpen?: (p: string) => void; onRead?: (p: string) => void } = {}): SourceFs & { openedPaths: string[]; listed: string[] } {
  const openedPaths: string[] = [];
  const listed: string[] = [];
  const names = new Map<number, string>();
  return {
    ...NODE_SOURCE_FS,
    openedPaths,
    listed,
    readdir: (p, max) => (listed.push(p), NODE_SOURCE_FS.readdir(p, max)),
    opened: {
      ...NODE_SOURCE_FS.opened,
      openRead: (p) => {
        o.onOpen?.(p);
        openedPaths.push(p);
        const fd = NODE_SOURCE_FS.opened.openRead(p);
        names.set(fd, p);
        return fd;
      },
      read: (fd, b, off, len, pos) => {
        const n = NODE_SOURCE_FS.opened.read(fd, b, off, len, pos);
        o.onRead?.(names.get(fd)!);
        return n;
      },
    },
  };
}

export interface Looked extends Inspection {
  taken: Map<string, string>;
  of(path: string): FileFact | undefined;
  reason(path: string): string | undefined;
}

/** One walk over a folder, without storage. */
export async function look(root: string, o: { settings?: ScopeSettings; attributes?: AttributeWorld; fs?: SourceFs; limits?: Limits; own?: (p: string) => boolean; io?: (s: SourceIo) => SourceIo } = {}): Promise<Looked> {
  const plain = openSource({ platform: HOST, attributes: (o.attributes ?? attributeWorld()).source, ...(o.fs !== undefined ? { fs: o.fs } : {}) });
  const io = o.io?.(plain) ?? plain;
  const r = await io.establish(root);
  if ('problem' in r) throw new Error(r.problem);
  const taken = new Map<string, string>();
  const i = await inspect({ io, chain: r.chain, sourceName: path.basename(root), settings: o.settings ?? NO_SETTINGS, own: o.own ?? (() => false), take: (b) => b.forEach((x) => taken.set(x.fact.path, x.text)), ...(o.limits !== undefined ? { limits: o.limits } : {}) });
  io.close();
  return { ...i, taken, of: (p) => i.files.find((f) => f.path === p), reason: (p) => i.leftOut.find((x) => x.path === p)?.reason };
}

export interface ProjectWorld {
  w: FakeWindows;
  /** The simulated private folder. */
  app: string;
  sec: SecurityFixtureOptions & { paths: NonNullable<SecurityFixtureOptions['paths']> };
  probe: MockProbe;
  locks: FakeLockRegistry;
  attributes: AttributeWorld;
  place: PlaceContext;
  /** The invented project. */
  folder: string;
  storage: (hooks?: StorageOptions['hooks']) => ProjectStorage;
}

export function projectWorld(prefix: string, o: { app?: boolean } = {}): ProjectWorld {
  const w = fakeWindows(`pj-${prefix}`);
  const app = path.join(w.localAppData, 'Boardroom');
  if (o.app !== false) {
    fs.mkdirSync(app);
    writeFile(path.join(app, 'state', 'work-root.jsonl'), 'not read here\n');
  }
  const sec: ProjectWorld['sec'] = { token: TOKEN, paths: { [w.profile]: { sddl: SDDL_HOME }, [app]: { sddl: SDDL_A }, [path.join(app, 'state')]: { sddl: SDDL_B } } };
  const probe = emulatedProbe({ get paths() { return sec.paths; }, get token() { return sec.token; }, get privateFile() { return sec.privateFile; } } as SecurityFixtureOptions);
  const locks = new FakeLockRegistry();
  const folder = bakery(path.join(w.root, 'Projects', 'bakery-planner'));
  const dataDir = path.join(w.root, 'BoardroomProgram', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  return {
    w, app, sec, probe, locks, folder, attributes: attributeWorld(),
    place: { platform: HOST, profile: w.profile, system: [w.systemRoot], own: [app], data: [dataDir] },
    storage: (hooks = {}) => createProjectStorage({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.profile, probe, hooks: { lock: () => locks.provider('writer'), realpath: (p) => p, ...hooks } }),
  };
}

export interface ServiceWorld extends ProjectWorld {
  db: Db;
  service: ProjectService;
  log: string[];
  clock: { now: Date };
  /** Another service on the same database and storage, like a new start of Boardroom. */
  restart(o?: ServiceOptions): Promise<void>;
}
export interface ServiceOptions {
  hooks?: StorageOptions['hooks'];
  fs?: SourceFs;
  limits?: Limits;
  guard?: () => void;
}

export async function serviceWorld(prefix: string, o: ServiceOptions & { dbFile?: string; db?: Db; world?: ProjectWorld } = {}): Promise<ServiceWorld> {
  const x = o.world ?? projectWorld(prefix);
  const db = o.db ?? openDatabase(o.dbFile ?? ':memory:');
  const log: string[] = [];
  const clock = { now: new Date('2026-12-29T10:00:00.000Z') };
  const make = (s: ServiceOptions): ProjectService =>
    new ProjectService({
      db, storage: x.storage(s.hooks), place: x.place, now: () => clock.now, log: (l) => log.push(l),
      source: () => (x.attributes.opened++, openSource({ platform: HOST, attributes: x.attributes.source, ...(s.fs !== undefined ? { fs: s.fs } : {}) })),
      ...(s.limits !== undefined ? { limits: s.limits } : {}), ...(s.guard !== undefined ? { instanceGuard: s.guard } : {}),
    });
  const world: ServiceWorld = {
    ...x, db, log, clock, service: make(o),
    restart: async (n = {}) => {
      await world.service.close();
      world.service = make(n);
      await world.service.start();
    },
  };
  await world.service.start();
  return world;
}

type Command = Record<string, unknown> & { kind: string };
/** One command, and the end of the work it started. */
export async function run(x: ServiceWorld, c: Command): Promise<ProjectResult> {
  const r = x.service.execute({ actor: 'human', ...c });
  await x.service.idle();
  return r;
}
export async function done(x: ServiceWorld, c: Command): Promise<string> {
  const r = await run(x, c);
  if (!r.ok) throw new Error(`${c.kind}: ${r.code}: ${r.message}`);
  return r.projectId ?? '';
}
export async function view(x: ServiceWorld, id: string): Promise<ProjectView> {
  const v = await x.service.project(id);
  if (v === null) throw new Error('no such project');
  return v;
}
/** A project with its folder connected. */
export async function connected(x: ServiceWorld, name = 'Bakery planner', folder = x.folder): Promise<string> {
  const id = await done(x, { kind: 'create-project', name });
  await done(x, { kind: 'connect-folder', projectId: id, path: folder });
  const v = await view(x, id);
  if (v.source === null) throw new Error(`not connected: ${v.notice?.code}`);
  return id;
}
/** Preview, confirmation and capture. Returns the notice code. */
export async function snapshot(x: ServiceWorld, id: string): Promise<string> {
  await done(x, { kind: 'inspect', projectId: id });
  const p = (await view(x, id)).preview;
  if (p === null || p.digest === null) throw new Error(`no preview: ${(await view(x, id)).notice?.code}`);
  await done(x, { kind: 'capture', projectId: id, confirmedDigest: p.digest });
  return (await view(x, id)).notice?.code ?? '';
}
export const databaseOf = (x: ProjectWorld, id: string): string => path.join(x.app, 'projects', id, 'snapshots.sqlite');
