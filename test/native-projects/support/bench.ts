/** The production project code on one X0 fixture (Assignment 016C). */
import type { Db } from '../../../src/app/db.ts';
import { openDatabase } from '../../../src/app/db.ts';
import type { ProjectView } from '../../../src/projects/api-types.ts';
import { type FileFact, inspect, type Inspection } from '../../../src/projects/inspect.ts';
import { type Limits, NO_SETTINGS } from '../../../src/projects/rules.ts';
import { ProjectService } from '../../../src/projects/service.ts';
import { openSource, type SourceFs, type SourceIo } from '../../../src/projects/source.ts';
import { createProjectStorage } from '../../../src/projects/storage.ts';
import { createEnvView } from '../../../src/readiness/env-access.ts';
import { type HomeWriteIo, NODE_HOME_WRITE_IO } from '../../../src/readiness/home-init.ts';
import { HarnessError } from '../../native-s3/support/case.ts';
import type { World } from './world.ts';

export interface Watched extends SourceFs {
  /** Every file opened and every folder listed by the production code. */
  opened: SourceFs['opened'];
  openedPaths: string[];
  listed: string[];
}
/** The world's read-only file access, remembering what was used and acting at that moment. */
export function watch(w: World, on: { open?: (p: string) => void; read?: (p: string) => void } = {}): Watched {
  const inner = w.sourceFs;
  const names = new Map<number, string>();
  const openedPaths: string[] = [];
  const listed: string[] = [];
  return {
    ...inner,
    openedPaths,
    listed,
    readdir: (p, max) => (listed.push(p), inner.readdir(p, max)),
    opened: {
      ...inner.opened,
      openRead: (p) => {
        on.open?.(p);
        openedPaths.push(p);
        const fd = inner.opened.openRead(p);
        names.set(fd, p);
        return fd;
      },
      read: (fd, b, off, len, pos) => {
        const n = inner.opened.read(fd, b, off, len, pos);
        on.read?.(names.get(fd)!);
        return n;
      },
    },
  };
}

export const source = (w: World, fs: SourceFs = w.sourceFs): SourceIo => openSource({ platform: w.platform, attributes: w.attributes(), fs });

export interface Looked extends Inspection {
  taken: Map<string, string>;
  reason(path: string): string | undefined;
}
/** One inspection without storage. Throws what the production code throws. */
export async function look(w: World, root: string, fs?: SourceFs, taken = new Map<string, string>()): Promise<Looked> {
  const io = source(w, fs);
  try {
    const place = await io.establish(root);
    if ('problem' in place) throw new HarnessError(`the invented project was not accepted: ${place.problem}`);
    const take = (b: { fact: FileFact; text: string }[]): void => b.forEach((x) => taken.set(x.fact.path, x.text));
    const i = await inspect({ io, chain: place.chain, sourceName: 'invented', settings: NO_SETTINGS, own: () => false, take });
    return { ...i, taken, reason: (p) => i.leftOut.find((x) => x.path === p)?.reason };
  } finally {
    io.close();
  }
}

/** Storage writes go through the case base, so that everything Boardroom creates is registered with its creation evidence. */
function registered(w: World): HomeWriteIo {
  const inner = NODE_HOME_WRITE_IO;
  return {
    mkdir: (p) => {
      const r = w.base.mkdir(w.rel(p), { mkdir: () => inner.mkdir(p) });
      if (!r.ok) throw Object.assign(new Error(r.reason), { code: r.reason.includes('EEXIST') ? 'EEXIST' : 'EBOUNDARY' });
    },
    createFile: (p, bytes) => {
      const why = w.base.checkBeforeMutation(w.rel(p));
      if (why !== null) throw Object.assign(new Error(why), { code: 'EBOUNDARY' });
      const st = inner.createFile(p, bytes);
      w.base.adoptMade(w.rel(p), 'file', { kind: 'exclusive-file', identity: { dev: st.dev, ino: st.ino, birth: st.birthtimeNs } });
      return st;
    },
    append: inner.append,
  };
}

export class Bench {
  readonly w: World;
  readonly db: Db = openDatabase(':memory:');
  fs: SourceFs;
  readonly #limits: Limits | undefined;
  service: ProjectService;

  constructor(w: World, limits?: Limits) {
    this.w = w;
    this.fs = w.sourceFs;
    this.#limits = limits;
    this.service = this.#make();
  }
  #make(): ProjectService {
    const { w } = this;
    const app = w.use(w.base.abs('Boardroom'));
    return new ProjectService({
      db: this.db,
      storage: createProjectStorage({ platform: 'win32', env: createEnvView(w.env, 'win32'), homeDir: w.homeDir, probe: w.probe, hooks: { write: registered(w), lock: () => w.lock(), ...(w.realpath !== undefined ? { realpath: w.realpath } : {}) } }),
      place: { platform: w.platform, profile: w.homeDir, system: [], own: [app], data: [] },
      source: () => source(w, this.fs),
      ...(this.#limits !== undefined ? { limits: this.#limits } : {}),
    });
  }
  async start(): Promise<void> {
    await this.service.start();
    const o = this.service.overview();
    if (!o.available) throw new HarnessError(`project storage is not usable on the fixture (${o.reason?.code ?? 'not checked'})`);
  }
  async restart(): Promise<void> {
    await this.service.close();
    this.service = this.#make();
    await this.service.start();
  }
  async view(id: string): Promise<ProjectView> {
    const v = await this.service.project(id);
    if (v === null) throw new HarnessError('the project no longer exists');
    return v;
  }
  /** One command and the end of its work; the code of its notice, or of its refusal. */
  async run(id: string | null, c: Record<string, unknown> & { kind: string }): Promise<{ id: string; code: string; ok: boolean }> {
    const r = this.service.execute({ actor: 'human', ...(id === null ? {} : { projectId: id }), ...c });
    await this.service.idle();
    if (!r.ok) return { id: '', code: r.code, ok: false };
    const at = r.projectId ?? id ?? '';
    const n = (await this.service.project(at))?.notice ?? null;
    return { id: at, code: n?.code ?? '', ok: n?.ok !== false };
  }
  async #need(id: string | null, c: Record<string, unknown> & { kind: string }): Promise<string> {
    const r = await this.run(id, c);
    if (!r.ok) throw new HarnessError(`${c.kind}: ${r.code}`);
    return r.id;
  }
  async project(name: string, folder: string): Promise<string> {
    const id = await this.#need(null, { kind: 'create-project', name });
    await this.#need(id, { kind: 'connect-folder', path: folder });
    if ((await this.view(id)).source === null) throw new HarnessError('the invented folder was not connected');
    return id;
  }
  async preview(id: string): Promise<NonNullable<ProjectView['preview']>> {
    await this.#need(id, { kind: 'inspect' });
    const p = (await this.view(id)).preview;
    if (p === null) throw new HarnessError(`no preview: ${(await this.view(id)).notice?.code ?? '-'}`);
    return p;
  }
  async capture(id: string, digest: string | null): Promise<string> {
    return (await this.run(id, { kind: 'capture', confirmedDigest: digest })).code;
  }
  /** Ends the use of the storage and the registration of what Boardroom itself deleted. */
  async close(): Promise<void> {
    await this.service.close();
    this.db.close();
    for (const o of this.w.base.registered().filter((x) => x.rel.startsWith('Boardroom\\')).reverse()) if (this.w.base.absent(o.rel)) this.w.base.release(o.rel);
  }
}
