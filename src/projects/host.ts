/**
 * The project service on this computer (Assignment 016C). Only the start module
 * of the application uses it; tests build the service with simulated parts.
 */
import path from 'node:path';
import type { Db } from '../app/db.ts';
import { createEnvView } from '../readiness/env-access.ts';
import { createWindowsProbe, NULL_PROBE } from '../readiness/metadata-probe.ts';
import { ProjectService } from './service.ts';
import { openSource, type PlaceContext } from './source.ts';
import { createProjectStorage } from './storage.ts';
import { openWindowsLister } from './windows-lister.ts';

export interface ProjectHost {
  db: Db;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  repoRoot: string;
  /** Folder of the conversation database. */
  dataDir: string;
  /** Null when Boardroom was started without one. */
  workRoot: string | null;
  instanceGuard: () => void;
  log: (line: string) => void;
}

/** Places that are never a project, from fixed names and the known Windows locations. */
export function placeContext(h: Pick<ProjectHost, 'platform' | 'env' | 'homeDir' | 'repoRoot' | 'dataDir' | 'workRoot'>): PlaceContext {
  const view = createEnvView(h.env, h.platform);
  const get = (n: string): string[] => {
    const v = view.get(n);
    return v === undefined || v === '' ? [] : [v];
  };
  const api = h.platform === 'win32' ? path.win32 : path.posix;
  const local = get('LOCALAPPDATA');
  return {
    platform: h.platform,
    profile: h.homeDir,
    system: h.platform === 'win32' ? [...new Set(['SYSTEMROOT', 'WINDIR', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'PROGRAMDATA'].flatMap(get))] : ['/bin', '/boot', '/dev', '/etc', '/lib', '/proc', '/sbin', '/sys', '/usr'],
    own: [...local.map((l) => api.join(l, 'Boardroom')), ...(h.workRoot === null ? [] : [api.resolve(h.workRoot)]), ...['.claude', '.codex', '.grok'].map((n) => api.join(h.homeDir, n))],
    data: [...new Set([h.dataDir, api.join(h.repoRoot, 'data'), api.join(h.repoRoot, 'diagnostics-output')])],
  };
}

export function createHostProjects(h: ProjectHost): ProjectService {
  const systemRoot = Object.entries(h.env).find(([k]) => k.toUpperCase() === 'SYSTEMROOT')?.[1];
  const windows = h.platform === 'win32' && systemRoot !== undefined;
  return new ProjectService({
    db: h.db,
    storage: createProjectStorage({ platform: h.platform, env: createEnvView(h.env, h.platform), homeDir: h.homeDir, probe: windows ? createWindowsProbe({ systemRoot, parentEnv: h.env }) : NULL_PROBE }),
    place: placeContext(h),
    source: () => openSource({ platform: h.platform, attributes: windows ? openWindowsLister({ systemRoot, parentEnv: h.env }) : null }),
    instanceGuard: h.instanceGuard,
    log: h.log,
  });
}
