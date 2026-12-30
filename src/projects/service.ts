/**
 * Projects and their snapshots as the browser uses them (Assignment 016C;
 * specification 0.4, sections 5, 6 and 12).
 *
 * Every change is one strict human command. Looking at a folder, making a
 * snapshot, deleting and creating storage are work that takes time: one such
 * piece of work runs at a time, in small steps, and can be stopped. Nothing
 * here watches a folder, repeats or continues work by itself, starts a program
 * of a project, contacts anyone or gives a provider anything.
 *
 * A snapshot is made from a confirmed preview only. The capture looks at the
 * folder again and is discarded unless it finds exactly what was confirmed.
 *
 * Log lines and refusals hold fixed codes, counts and snapshot numbers; never
 * a project, folder or file name, a search word or text (SEC-8).
 */
import path from 'node:path';
import { CommandError } from '../app/commands.ts';
import type { Db } from '../app/db.ts';
import { identityEquals } from '../workroot/journal-schema.ts';
import { difference, type FileFact, type Inspection, InspectionStopped, inspect, type LeftOut } from './inspect.ts';
import type { ChangesView, FolderView, LeftOutGroup, NameHits, Notice, PreviewView, ProjectResult, ProjectsView, ProjectView, StoredFile, TextHits, Work, WorkKind } from './api-types.ts';
import { type FolderSource, type Project, Registry, WORDING } from './registry.ts';
import { GROUPS, LIMITS, type Limits, parseSettings, REASONS, type Reason, type ScopeSettings } from './rules.ts';
import { FINDINGS } from './screening.ts';
import { type SnapshotFacts, SnapshotStore, StoreDamaged } from './snapshot-store.ts';
import { acceptPlace, ownDataInside, PLACE_PROBLEMS, type PlaceContext, type PlaceProblem, type SourceIo } from './source.ts';
import { type ProjectStorage, STORAGE_PROBLEMS, StorageRefusal } from './storage.ts';

export const REMINDER_DAYS = 30;
export const MAX_HITS = 200;
const LISTED_NAMES = 200;

export type ProjectCommand =
  | { kind: 'check-storage' }
  | { kind: 'create-project'; name: string }
  | { kind: 'connect-folder'; projectId: string; path: string }
  | { kind: 'disconnect-folder'; projectId: string }
  | { kind: 'set-scope'; projectId: string; include: unknown; patterns: unknown }
  | { kind: 'inspect'; projectId: string }
  | { kind: 'capture'; projectId: string; confirmedDigest: string }
  | { kind: 'stop-work'; projectId: string }
  | { kind: 'delete-snapshot'; projectId: string; number: number; confirm: string }
  | { kind: 'delete-project'; projectId: string; confirmName: string }
  | { kind: 'connect-channel'; projectId: string; channelId: string }
  | { kind: 'disconnect-channel'; channelId: string };

const SHAPES: Record<ProjectCommand['kind'], readonly string[]> = {
  'check-storage': [],
  'create-project': ['name'],
  'connect-folder': ['projectId', 'path'],
  'disconnect-folder': ['projectId'],
  'set-scope': ['projectId', 'include', 'patterns'],
  inspect: ['projectId'],
  capture: ['projectId', 'confirmedDigest'],
  'stop-work': ['projectId'],
  'delete-snapshot': ['projectId', 'number', 'confirm'],
  'delete-project': ['projectId', 'confirmName'],
  'connect-channel': ['projectId', 'channelId'],
  'disconnect-channel': ['channelId'],
};
const PROJECT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._&()-]{0,58}[\p{L}\p{N})]$|^[\p{L}\p{N}]$/u;

export function parseProjectCommand(input: unknown): ProjectCommand {
  const fail = (m: string): never => {
    throw new CommandError('invalid_command', m);
  };
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return fail('a command must be an object');
  const o = input as Record<string, unknown>;
  if (typeof o.kind !== 'string' || !Object.hasOwn(SHAPES, o.kind)) return fail('unknown command kind');
  const fields = SHAPES[o.kind as ProjectCommand['kind']];
  for (const k of Object.keys(o)) if (k !== 'kind' && k !== 'actor' && !fields.includes(k)) return fail(`unexpected field "${k}"`);
  for (const k of fields) if (!Object.hasOwn(o, k)) return fail(`missing field "${k}"`);
  if (o.actor !== 'human') throw new CommandError('forged_actor', 'only a human can issue commands');
  for (const k of ['projectId', 'channelId'] as const) if (fields.includes(k) && (typeof o[k] !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(o[k]))) return fail(`${k} must be a number of Boardroom`);
  for (const k of ['path', 'confirm', 'confirmName', 'name'] as const) if (fields.includes(k) && (typeof o[k] !== 'string' || o[k].length > 2000)) return fail(`${k} must be text`);
  if (fields.includes('name') && !PROJECT_NAME.test(o.name as string)) return fail('a project name has 1 to 60 letters, digits, spaces or . _ & ( ) -');
  if (fields.includes('confirmedDigest') && !/^[0-9a-f]{64}$/.test(String(o.confirmedDigest))) return fail('confirmedDigest must be a SHA-256');
  if (fields.includes('number') && (!Number.isSafeInteger(o.number) || (o.number as number) < 1)) return fail('number must be a snapshot number');
  const { actor: _, ...rest } = o;
  return rest as unknown as ProjectCommand;
}

export interface ProjectServiceOptions {
  db: Db;
  storage: ProjectStorage;
  place: PlaceContext;
  /** Opens the read-only access to a source; its helper process ends with close(). */
  source: () => SourceIo;
  instanceGuard?: () => void;
  now?: () => Date;
  limits?: Limits;
  log?: (line: string) => void;
}

interface Preview {
  inspection: Inspection;
  settings: ScopeSettings;
  sourceId: string;
  madeAt: string;
}

const refusal = (code: string, message: string): ProjectResult => ({ ok: false, code, message });

/** One folder level of a list. */
export function folderView(files: readonly FileFact[], leftOut: readonly LeftOut[], folder: string): FolderView {
  const prefix = folder === '' ? '' : `${folder}/`;
  const folders = new Map<string, { name: string; files: number; textBytes: number; leftOut: number }>();
  const sub = (p: string): { name: string; files: number; textBytes: number; leftOut: number } | null => {
    const i = p.indexOf('/', prefix.length);
    if (i < 0) return null;
    const name = p.slice(prefix.length, i);
    let f = folders.get(name);
    if (f === undefined) folders.set(name, (f = { name, files: 0, textBytes: 0, leftOut: 0 }));
    return f;
  };
  const out: FolderView = { folder, folders: [], files: [], leftOut: [] };
  for (const f of files) {
    if (!f.path.startsWith(prefix)) continue;
    const s = sub(f.path);
    if (s === null) out.files.push({ name: f.path.slice(prefix.length), size: f.size, lines: f.lines, withheld: f.withheld.length });
    else {
      s.files++;
      s.textBytes += f.size;
    }
  }
  for (const x of leftOut) {
    if (!x.path.startsWith(prefix)) continue;
    const s = sub(x.path);
    if (s === null) out.leftOut.push({ name: x.path.slice(prefix.length), kind: x.kind, reason: x.reason, text: REASONS[x.reason]?.[1] ?? '' });
    else s.leftOut++;
  }
  out.folders = [...folders.values()].sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export class ProjectService {
  readonly #o: ProjectServiceOptions;
  readonly #registry: Registry;
  readonly #log: (line: string) => void;
  readonly #stores = new Map<string, SnapshotStore>();
  readonly #problems = new Map<string, { code: string; message: string }>();
  readonly #previews = new Map<string, Preview>();
  readonly #notices = new Map<string, Notice>();
  #available: { ok: boolean; reason: { code: string; message: string } | null } = { ok: false, reason: null };
  #creation: Notice | null = null;
  #work: Work | null = null;
  #running: Promise<void> = Promise.resolve();
  #opening: Promise<unknown> = Promise.resolve();
  #search = 0;
  #closed = false;
  #listener: (projectId: string | null) => void = () => undefined;
  #lastTold = 0;

  constructor(o: ProjectServiceOptions) {
    this.#o = o;
    this.#registry = new Registry(o.db, o.instanceGuard ?? (() => undefined), () => this.#now());
    this.#log = o.log ?? (() => undefined);
  }

  #now(): string {
    return (this.#o.now?.() ?? new Date()).toISOString();
  }
  /** Told when something changed, so that the browser reads again. */
  onChange(f: (projectId: string | null) => void): void {
    this.#listener = f;
  }
  #tell(projectId: string | null, always = true): void {
    const t = performance.now();
    if (!always && t - this.#lastTold < 400) return;
    this.#lastTold = t;
    this.#listener(projectId);
  }

  // ----------------------------------------------------------------- start and end

  /** Checks the private storage and finishes interrupted creations and deletions. Runs after the start, not before it. */
  async start(): Promise<void> {
    await this.#check();
    if (!this.#available.ok) return;
    for (const p of this.#registry.list()) if (p.state === 'creating' || p.state === 'deleting') await this.#finishRemoval(p.id, p.state);
    this.#tell(null);
  }
  async #check(): Promise<void> {
    const r = await this.#o.storage.problem();
    this.#available = r === null ? { ok: true, reason: null } : { ok: false, reason: { code: r.code, message: STORAGE_PROBLEMS[r.code] } };
    this.#log(`projects: ${r === null ? 'private storage checked' : `not available (${r.code}${r.detail === null ? '' : `, ${r.detail}`})`}`);
    this.#tell(null);
  }
  async #finishRemoval(id: string, state: Project['state']): Promise<boolean> {
    try {
      await this.#o.storage.remove(id);
    } catch (e) {
      if (!(e instanceof StorageRefusal)) throw e;
      // An object without its line was never used; it is left where it is.
      if (!(state === 'creating' && e.code === 'not-recorded')) {
        this.#problems.set(id, { code: e.code, message: STORAGE_PROBLEMS[e.code] });
        this.#log(`projects: removal not finished (${e.code})`);
        return false;
      }
    }
    this.#registry.endDeletion(id);
    this.#problems.delete(id);
    return true;
  }
  /** Stops work, waits for its end and closes every file. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#search++;
    if (this.#work !== null) this.#work.stopping = true;
    await this.#running.catch(() => undefined);
    await this.#opening.catch(() => undefined);
    for (const s of this.#stores.values()) s.close();
    this.#stores.clear();
  }
  /** Resolves when nothing is running (tests). */
  async idle(): Promise<void> {
    while (this.#work !== null) await this.#running;
  }

  // ----------------------------------------------------------------- views

  overview(): ProjectsView {
    const channels = this.#registry.channels();
    return {
      available: this.#available.ok,
      reason: this.#available.reason,
      projects: this.#registry.list().map((p) => ({ id: p.id, name: p.name, state: p.state, channels: channels.filter((c) => c.projectId === p.id).length })),
      channels: channels.map(({ channelId, projectId }) => ({ channelId, projectId })),
      work: this.#work,
      notice: this.#creation,
      groups: Object.entries(GROUPS).map(([id, label]) => ({ id, label })),
      limits: { files: this.#limits.files, textBytes: this.#limits.textBytes, fileBytes: this.#limits.fileBytes },
      wording: WORDING,
    };
  }
  get #limits(): Limits {
    return this.#o.limits ?? LIMITS;
  }

  /** Opens a project's storage after a complete check; afterwards only the file's identity is compared. */
  #open(projectId: string): Promise<SnapshotStore | null> {
    const run = async (): Promise<SnapshotStore | null> => {
      const old = this.#stores.get(projectId);
      if (old !== undefined && this.#o.storage.same(projectId)) return old;
      if (old !== undefined) {
        old.close();
        this.#stores.delete(projectId);
      }
      if (this.#closed || !this.#available.ok || this.#registry.get(projectId)?.state !== 'active') return null;
      try {
        const file = await this.#o.storage.verify(projectId);
        const s = SnapshotStore.open(file, projectId, { create: false });
        this.#stores.set(projectId, s);
        // Not while this very project is being captured or cleaned.
        const n = await s.clean();
        if (n > 0) {
          this.#log(`projects: ${n} unfinished snapshot(s) removed`);
          this.#note(projectId, 'capture', false, 'interrupted', 'A snapshot was not finished when Boardroom was closed. Its remains were removed.');
        }
        this.#problems.delete(projectId);
        return s;
      } catch (e) {
        this.#blocked(projectId, e);
        return null;
      }
    };
    const r = this.#opening.then(run, run);
    this.#opening = r;
    return r;
  }
  /** Records why a project cannot be used. Anything unexpected keeps propagating. */
  #blocked(projectId: string, e: unknown): void {
    if (e instanceof StorageRefusal) this.#problems.set(projectId, { code: e.code, message: STORAGE_PROBLEMS[e.code] });
    else if (e instanceof StoreDamaged) {
      this.#problems.set(projectId, { code: 'store-damaged', message: 'The stored snapshots of this project are damaged. Nothing from them is shown. Other projects are not affected. Delete the project and make it again, or restore your own backup.' });
      this.#stores.get(projectId)?.close();
      this.#stores.delete(projectId);
    } else throw e;
    this.#log(`projects: storage refused (${e instanceof StorageRefusal ? e.code : (e as StoreDamaged).detail})`);
  }

  async project(id: string): Promise<ProjectView | null> {
    const p = this.#registry.get(id);
    if (p === null) return null;
    const damaged = this.#problems.get(id)?.code === 'store-damaged';
    const store = p.state === 'active' && !damaged ? await this.#open(id) : null;
    let list: SnapshotFacts[] = [];
    try {
      list = store?.list() ?? [];
    } catch (e) {
      this.#blocked(id, e);
    }
    const now = Date.parse(this.#now());
    const source = this.#registry.source(id);
    const preview = this.#previews.get(id);
    const newest = list[0];
    return {
      id, name: p.name, state: p.state, createdAt: p.createdAt, settings: p.settings,
      source: source === null ? null : { name: source.name, path: source.path, connectedAt: source.connectedAt },
      channels: this.#registry.channels().filter((c) => c.projectId === id).map((c) => ({ id: c.channelId, name: c.name })),
      problem: this.#problems.get(id) ?? (this.#available.ok ? null : this.#available.reason),
      snapshots: list.map((s) => {
        const unusedDays = Math.max(0, Math.floor((now - Date.parse(s.usedAt)) / 86_400_000));
        return { number: s.number, madeAt: s.madeAt, usedAt: s.usedAt, identity: s.identity, files: s.files, textBytes: s.textBytes, leftOut: s.listed - s.files, withheld: s.withheld, settings: s.settings, unusedDays, remind: unusedDays >= REMINDER_DAYS };
      }),
      preview: preview === undefined ? null : this.#previewView(preview, store, newest),
      work: this.#work?.projectId === id ? this.#work : null,
      notice: this.#notices.get(id) ?? null,
      permissions: this.#registry.permissions(id),
    };
  }
  #previewView(p: Preview, store: SnapshotStore | null, newest: SnapshotFacts | undefined): PreviewView {
    const i = p.inspection;
    const byReason = new Map<Reason, { count: number; folders: number }>();
    for (const x of i.leftOut) {
      const c = byReason.get(x.reason) ?? { count: 0, folders: 0 };
      c.count++;
      if (x.kind === 'dir') c.folders++;
      byReason.set(x.reason, c);
    }
    let changes: ChangesView | null = null;
    if (store !== null && newest !== undefined && i.over === null) {
      const d = difference(store.index(newest.number).files, i.files);
      changes = { since: newest.number, added: d.added.length, changed: d.changed.length, removed: d.removed.length, names: { added: d.added.slice(0, LISTED_NAMES), changed: d.changed.slice(0, LISTED_NAMES), removed: d.removed.slice(0, LISTED_NAMES) } };
    }
    const withheld = i.files.flatMap((f) => f.withheld.map((w) => ({ path: f.path, line: w.line, kind: FINDINGS[w.kind] })));
    return {
      digest: i.digest, madeAt: p.madeAt, files: i.files.length, textBytes: i.textBytes, folders: i.folders, listed: i.listed, over: i.over, largest: i.over === null ? [] : i.largest,
      leftOut: (Object.keys(REASONS) as Reason[]).filter((r) => byReason.has(r)).map((r) => ({ reason: r, class: REASONS[r][0], text: REASONS[r][1], ...byReason.get(r)! })),
      withheld: withheld.slice(0, LISTED_NAMES), withheldCount: withheld.length, changes,
    };
  }

  previewFolder(id: string, folder: string): FolderView | null {
    const p = this.#previews.get(id);
    return p === undefined ? null : folderView(p.inspection.files, p.inspection.leftOut, folder);
  }

  /** Runs `f` on one usable snapshot. Damage blocks the project and gives null. */
  async #on<T>(id: string, number: number, f: (s: SnapshotStore, facts: SnapshotFacts) => T | Promise<T>): Promise<T | null> {
    if (this.#problems.get(id)?.code === 'store-damaged') return null;
    const s = await this.#open(id);
    if (s === null) return null;
    try {
      const facts = s.get(number);
      if (facts === null) return null;
      if (!s.intact(facts)) throw new StoreDamaged('list');
      const r = await f(s, facts);
      s.used(number, this.#now());
      return r;
    } catch (e) {
      this.#blocked(id, e);
      this.#tell(id);
      return null;
    }
  }
  folder(id: string, number: number, folder: string): Promise<FolderView | null> {
    return this.#on(id, number, (s) => {
      const x = s.index(number);
      return folderView(x.files, x.leftOut, folder);
    });
  }
  leftOut(id: string, number: number): Promise<LeftOutGroup[] | null> {
    return this.#on(id, number, (s) => {
      const list = s.index(number).leftOut;
      return (Object.keys(REASONS) as Reason[]).flatMap((reason) => {
        const e = list.filter((x) => x.reason === reason);
        return e.length === 0 ? [] : [{ reason, text: REASONS[reason][1], class: REASONS[reason][0], count: e.length, entries: e.slice(0, LISTED_NAMES).map(({ path: p, kind }) => ({ path: p, kind })) }];
      });
    });
  }
  file(id: string, number: number, file: string): Promise<StoredFile | null> {
    return this.#on(id, number, (s) => s.file(number, file));
  }
  searchNames(id: string, number: number, words: string): Promise<NameHits | null> {
    return this.#on(id, number, (s) => {
      const parts = words.toLowerCase().split(/\s+/).filter((x) => x !== '');
      const all = s.index(number).files.filter((f) => parts.every((p) => f.path.toLowerCase().includes(p)));
      return { paths: all.slice(0, MAX_HITS).map((f) => f.path), count: all.length };
    });
  }
  /** A new search ends the one before it. */
  searchText(id: string, number: number, words: string, matchCase: boolean): Promise<TextHits | null> {
    const mine = ++this.#search;
    return this.#on(id, number, (s) => s.search(number, words, { max: MAX_HITS, matchCase, cancelled: () => this.#search !== mine || this.#stores.get(id) !== s }));
  }

  // ----------------------------------------------------------------- commands

  execute(input: unknown): ProjectResult {
    let c: ProjectCommand;
    try {
      c = parseProjectCommand(input);
    } catch (e) {
      if (e instanceof CommandError) return refusal(e.code, e.message);
      throw e;
    }
    if (c.kind === 'check-storage') {
      if (this.#work !== null) return this.#busy();
      this.#creation = null;
      void this.start().catch(() => this.#log('projects: check failed'));
      return { ok: true };
    }
    if (c.kind === 'disconnect-channel') {
      if (this.#registry.projectOf(c.channelId) === null) return refusal('not_connected', 'This channel is not connected to a project.');
      this.#registry.disconnectChannel(c.channelId);
      this.#tell(null);
      return { ok: true };
    }
    if (c.kind === 'create-project') {
      if (!this.#available.ok) return refusal('projects_unavailable', this.#available.reason?.message ?? 'The private storage is still being checked. Try again in a moment.');
      if (this.#registry.nameTaken(c.name)) return refusal('name_taken', 'There is already a project with this name.');
      if (this.#work !== null) return this.#busy();
      this.#creation = null;
      const id = this.#registry.begin(c.name);
      this.#start('create', id, async () => {
        try {
          const file = await this.#o.storage.create(id);
          SnapshotStore.open(file, id, { create: true }).close();
          this.#registry.activate(id);
        } catch (e) {
          if (!(e instanceof StorageRefusal) && !(e instanceof StoreDamaged)) throw e;
          await this.#finishRemoval(id, 'creating');
          const code = e instanceof StorageRefusal ? e.code : 'write-failed';
          this.#creation = { kind: 'create', ok: false, code, message: `The project was not created. ${STORAGE_PROBLEMS[code]}`, at: this.#now() };
          this.#log(`projects: creation refused (${code})`);
        }
      });
      return { ok: true, projectId: id };
    }

    const p = this.#registry.get(c.projectId);
    if (p === null) return refusal('unknown_project', 'This project does not exist.');
    if (c.kind === 'stop-work') {
      if (this.#work?.projectId !== p.id) return refusal('nothing_running', 'Nothing is running for this project.');
      if (this.#work.kind !== 'inspect' && this.#work.kind !== 'capture') return refusal('not_stoppable', 'This step is short and has to finish.');
      this.#work.stopping = true;
      this.#tell(p.id);
      return { ok: true };
    }
    if (c.kind === 'delete-project') {
      if (c.confirmName !== p.name) return refusal('not_confirmed', 'The name does not match. Nothing was deleted.');
      if (p.state === 'creating') return refusal('project_busy', 'This project is still being set up.');
      if (this.#work !== null) return this.#busy();
      if (!this.#available.ok) return refusal('projects_unavailable', this.#available.reason?.message ?? 'The private storage is still being checked.');
      this.#start('delete-project', p.id, async () => {
        await this.#opening.catch(() => undefined);
        this.#stores.get(p.id)?.close();
        this.#stores.delete(p.id);
        this.#previews.delete(p.id);
        if (p.state === 'active') this.#registry.beginDeletion(p.id);
        await this.#finishRemoval(p.id, 'deleting');
      });
      return { ok: true };
    }
    if (p.state !== 'active') return refusal('project_busy', p.state === 'creating' ? 'This project is still being set up.' : 'This project is being deleted.');

    switch (c.kind) {
      case 'connect-channel': {
        if (!this.#registry.channelExists(c.channelId)) return refusal('unknown_channel', 'This channel does not exist.');
        if (this.#registry.projectOf(c.channelId) !== null) return refusal('channel_connected', 'This channel is already connected to a project. Disconnect it first.');
        this.#registry.connectChannel(c.channelId, p.id);
        this.#tell(null);
        return { ok: true };
      }
      case 'set-scope': {
        const s = parseSettings(c.include, c.patterns);
        if ('problem' in s) return refusal('invalid_scope', `Not saved: ${s.problem}.`);
        if (this.#work?.projectId === p.id) return this.#busy();
        this.#registry.setSettings(p.id, s.settings);
        // The old preview shows another scope and can no longer be confirmed.
        this.#previews.delete(p.id);
        this.#tell(p.id);
        return { ok: true };
      }
      case 'disconnect-folder': {
        if (this.#registry.source(p.id) === null) return refusal('no_folder', 'No folder is connected.');
        if (this.#work?.projectId === p.id) return this.#busy();
        this.#registry.disconnect(p.id);
        this.#previews.delete(p.id);
        this.#notices.delete(p.id);
        this.#tell(null);
        return { ok: true };
      }
      case 'connect-folder': {
        if (this.#registry.source(p.id) !== null) return refusal('folder_connected', 'This project already has a folder. Disconnect it first.');
        const place = acceptPlace(c.path, this.#o.place);
        if ('problem' in place) return refusal(place.problem, PLACE_PROBLEMS[place.problem]);
        if (this.#work !== null) return this.#busy();
        this.#start('connect', p.id, async () => {
          const io = this.#o.source();
          try {
            const r = await io.establish(place.path);
            if ('problem' in r) return this.#placeNotice(p.id, 'connect', r.problem);
            this.#registry.connect(p.id, { name: path.win32.basename(place.path), path: place.path, identity: r.chain.at(-1)!.identity });
            this.#note(p.id, 'connect', true, 'connected', 'The folder is connected. Nothing has been copied. Next, look at what a snapshot would contain.');
          } finally {
            io.close();
          }
        });
        return { ok: true };
      }
      case 'inspect':
      case 'capture': {
        const source = this.#registry.source(p.id);
        if (source === null) return refusal('no_folder', 'No folder is connected, so no new snapshot can be made. Existing snapshots stay.');
        if (this.#problems.has(p.id)) return refusal('project_blocked', this.#problems.get(p.id)!.message);
        if (this.#work !== null) return this.#busy();
        if (c.kind === 'inspect') {
          this.#previews.delete(p.id);
          this.#start('inspect', p.id, () => this.#inspect(p, source));
          return { ok: true };
        }
        const preview = this.#previews.get(p.id);
        if (preview === undefined || preview.sourceId !== source.id || preview.inspection.digest !== c.confirmedDigest) return refusal('no_preview', 'This preview is no longer current. Look at the folder again before you confirm.');
        if (preview.inspection.files.length === 0) return refusal('empty', 'There is nothing to store: every file was left out.');
        this.#registry.confirmSnapshot(p.id, c.confirmedDigest);
        this.#start('capture', p.id, () => this.#capture(p, source, preview));
        return { ok: true };
      }
      case 'delete-snapshot': {
        if (c.confirm !== `S-${c.number}`) return refusal('not_confirmed', 'The number does not match. Nothing was deleted.');
        if (this.#work !== null) return this.#busy();
        this.#start('delete-snapshot', p.id, async () => {
          const s = await this.#open(p.id);
          if (s === null) return;
          if (s.get(c.number) === null) return this.#note(p.id, 'delete-snapshot', false, 'unknown_snapshot', 'This snapshot does not exist any more.');
          this.#search++;
          await s.remove(c.number);
          this.#note(p.id, 'delete-snapshot', true, 'deleted', `S-${c.number} was deleted from Boardroom's storage.`);
          this.#log(`projects: S-${c.number} deleted`);
        });
        return { ok: true };
      }
    }
  }

  #busy(): ProjectResult {
    return refusal('busy', 'Boardroom is still working on a project. Wait until it has finished, or stop it.');
  }
  #note(projectId: string, kind: WorkKind, ok: boolean, code: string, message: string): void {
    this.#notices.set(projectId, { kind, ok, code, message, at: this.#now() });
  }
  #placeNotice(projectId: string, kind: WorkKind, problem: PlaceProblem): void {
    this.#note(projectId, kind, false, problem, PLACE_PROBLEMS[problem]);
    this.#log(`projects: folder refused (${problem})`);
  }
  #start(kind: WorkKind, projectId: string, f: () => Promise<void>): void {
    this.#work = { kind, projectId, startedAt: this.#now(), listed: 0, files: 0, textBytes: 0, stopping: false };
    this.#notices.delete(projectId);
    this.#running = (async () => {
      try {
        await f();
      } catch (e) {
        if (e instanceof InspectionStopped) {
          const stopped = e.code === 'cancelled';
          this.#note(projectId, kind, false, e.code, stopped ? 'Stopped. Nothing was stored.' : 'The folder was replaced or could not be read completely while Boardroom was looking at it. Nothing was stored. Look again.');
          this.#log(`projects: ${kind} ended (${e.code})`);
        } else if (e instanceof StorageRefusal || e instanceof StoreDamaged) this.#blocked(projectId, e);
        else if ((e as { code?: unknown }).code === 'instance_lost') {
          this.#closed = true;
          this.#log('projects: stopped, another Boardroom has taken over');
        } else {
          this.#note(projectId, kind, false, 'failed', 'This did not work because of an unexpected problem. Nothing usable was stored.');
          this.#log(`projects: ${kind} failed (${(e as NodeJS.ErrnoException | null)?.code ?? (e instanceof Error ? e.name : 'error')})`);
        }
      } finally {
        this.#work = null;
        this.#tell(null);
        this.#tell(projectId);
      }
    })();
    this.#tell(null);
  }

  /** The same walk for preview and capture. */
  async #walk(p: Project, source: FolderSource, take?: (batch: { fact: FileFact; text: string }[]) => void): Promise<Inspection | null> {
    const work = this.#work!;
    const io = this.#o.source();
    try {
      const place = acceptPlace(source.path, this.#o.place);
      if ('problem' in place) {
        this.#placeNotice(p.id, work.kind, place.problem);
        return null;
      }
      const r = await io.establish(place.path);
      if ('problem' in r) {
        this.#placeNotice(p.id, work.kind, r.problem);
        return null;
      }
      if (!identityEquals(r.chain.at(-1)!.identity, source.identity)) {
        this.#placeNotice(p.id, work.kind, 'replaced');
        return null;
      }
      return await inspect({
        io, chain: r.chain, sourceName: source.name, settings: p.settings, own: ownDataInside(place.path, this.#o.place), limits: this.#limits, cancelled: () => work.stopping || this.#closed,
        progress: (x) => {
          Object.assign(work, x);
          this.#tell(p.id, false);
        },
        ...(take === undefined ? {} : { take }),
      });
    } finally {
      io.close();
    }
  }
  async #inspect(p: Project, source: FolderSource): Promise<void> {
    const i = await this.#walk(p, source);
    if (i === null) return;
    this.#previews.set(p.id, { inspection: i, settings: p.settings, sourceId: source.id, madeAt: this.#now() });
    this.#log(`projects: looked at a folder: ${i.files.length} files, ${i.leftOut.length} left out${i.over === null ? '' : `, above the limit (${i.over})`}`);
  }
  async #capture(p: Project, source: FolderSource, preview: Preview): Promise<void> {
    const want = preview.inspection;
    const store = await this.#open(p.id);
    if (store === null) return;
    const newest = store.list()[0];
    if (newest !== undefined && newest.identity === want.identity) {
      this.#previews.delete(p.id);
      return this.#note(p.id, 'capture', true, 'unchanged', `Nothing has changed since S-${newest.number}, so no new snapshot was needed.`);
    }
    // The complete check again, directly before anything is written.
    this.#o.instanceGuard?.();
    await this.#o.storage.verify(p.id);
    const number = store.begin({ source: source.name, settings: p.settings, identity: want.identity!, digest: want.digest!, files: want.files.length, textBytes: want.textBytes, listed: want.listed, withheld: want.files.reduce((n, f) => n + f.withheld.length, 0) }, this.#now());
    let done = false;
    try {
      const got = await this.#walk(p, source, (batch) => {
        this.#o.instanceGuard?.();
        store.add(number, batch);
      });
      if (got === null) return;
      if (got.digest !== want.digest) {
        this.#previews.delete(p.id);
        this.#note(p.id, 'capture', false, 'changed-since-preview', 'The folder changed after the preview, so nothing was stored. Look at it again and confirm the new preview.');
        this.#log('projects: capture discarded (changed since the preview)');
        return;
      }
      this.#o.instanceGuard?.();
      store.finish(number, got.leftOut);
      done = true;
      this.#previews.delete(p.id);
      this.#note(p.id, 'capture', true, 'ready', `S-${number} is ready.`);
      this.#log(`projects: S-${number} ready: ${got.files.length} files`);
    } finally {
      if (!done && this.#stores.get(p.id) === store) await store.clean();
    }
  }
}
