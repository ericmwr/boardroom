/**
 * The record of project storage (Assignment 016C):
 *
 *   %LOCALAPPDATA%\Boardroom\projects.jsonl
 *
 * It is the evidence that Boardroom itself created the projects folder, a
 * project's folder and its database: after every exclusive creation one line
 * with the new object's identity is appended and flushed. It follows the
 * provider-home record (src/readiness/home-record.ts) with two additions:
 *
 *   intent   written before a project's folder is made. If Boardroom is ended
 *            between the creation and its line, the folder is recognized as an
 *            abandoned one: never used and never removed, but it does not block
 *            the other projects.
 *   removed  written after the object was removed.
 *
 * Pure: no file-system access. A record that is not exactly what this module
 * writes is damaged: it is never repaired, shortened or continued. It holds no
 * path, project name or file name.
 */
import type { FileIdentity } from '../workroot/journal-schema.ts';

export const PROJECTS_RECORD_FILE = 'projects.jsonl';
export const PROJECTS_FOLDER = 'projects';
export const SNAPSHOT_DATABASE = 'snapshots.sqlite';
export const MAX_RECORD_BYTES = 4 * 1024 * 1024;
const SCHEMA = 'boardroom.projects-record';
export const PROJECT_ID = /^proj_[0-9a-f]{32}$/;

export type StorageObject = { key: string; type: 'directory' | 'file' };
export const databaseKey = (projectId: string): string => `${projectId}/${SNAPSHOT_DATABASE}`;

export interface StorageRecord {
  appFolder: FileIdentity;
  /** Objects that exist according to the record. */
  created: Map<string, FileIdentity>;
  /** Projects whose folder was announced or made at some time. */
  announced: Set<string>;
  lines: number;
}

const id = (x: FileIdentity): FileIdentity => ({ volumeSerial: x.volumeSerial, fileId: x.fileId, creationTime: x.creationTime });
export const startLine = (app: FileIdentity): string => `${JSON.stringify({ seq: 0, kind: 'start', schema: SCHEMA, version: 1, appFolder: id(app) })}\n`;
export const intentLine = (seq: number, projectId: string): string => `${JSON.stringify({ seq, kind: 'intent', object: projectId })}\n`;
export const createdLine = (seq: number, key: string, identity: FileIdentity): string => `${JSON.stringify({ seq, kind: 'created', object: key, identity: id(identity) })}\n`;
export const removedLine = (seq: number, key: string): string => `${JSON.stringify({ seq, kind: 'removed', object: key })}\n`;

function validIdentity(x: unknown): x is FileIdentity {
  const v = x as FileIdentity | null;
  return typeof v === 'object' && v !== null && /^[0-9a-f]{1,16}$/.test(String(v.volumeSerial)) && /^[0-9a-f]{1,32}$/.test(String(v.fileId)) && /^[0-9]{1,20}$/.test(String(v.creationTime));
}

export function parseStorageRecord(bytes: Uint8Array): StorageRecord | null {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
  if (!text.endsWith('\n')) return null;
  const lines = text.slice(0, -1).split('\n');
  const r: StorageRecord = { appFolder: { volumeSerial: '0', fileId: '0', creationTime: '0' }, created: new Map(), announced: new Set(), lines: lines.length };
  for (const [seq, line] of lines.entries()) {
    let j: Record<string, unknown> | null;
    try {
      j = JSON.parse(line) as Record<string, unknown> | null;
    } catch {
      return null;
    }
    if (typeof j !== 'object' || j === null) return null;
    // Comparing with the line this module would write checks every field, its form and its order at once.
    if (seq === 0) {
      if (!validIdentity(j.appFolder) || startLine(j.appFolder) !== `${line}\n`) return null;
      r.appFolder = id(j.appFolder);
      continue;
    }
    const key = String(j.object);
    const [project, file] = key.split('/');
    const known = key === PROJECTS_FOLDER || (PROJECT_ID.test(project!) && (file === undefined || key === databaseKey(project!)));
    if (!known) return null;
    if (j.kind === 'intent') {
      if (!PROJECT_ID.test(key) || r.announced.has(key) || !r.created.has(PROJECTS_FOLDER) || intentLine(seq, key) !== `${line}\n`) return null;
      r.announced.add(key);
    } else if (j.kind === 'created') {
      if (!validIdentity(j.identity) || r.created.has(key) || createdLine(seq, key, j.identity) !== `${line}\n`) return null;
      if (key !== PROJECTS_FOLDER && !(file === undefined ? r.announced.has(key) : r.created.has(project!))) return null;
      r.created.set(key, id(j.identity));
    } else if (j.kind === 'removed') {
      if (key === PROJECTS_FOLDER || !r.created.has(key) || removedLine(seq, key) !== `${line}\n`) return null;
      if (file === undefined && r.created.has(databaseKey(key))) return null;
      r.created.delete(key);
    } else return null;
  }
  return r;
}
