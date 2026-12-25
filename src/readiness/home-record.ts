/**
 * The provider-home creation record (Assignment 010A):
 *
 *   %LOCALAPPDATA%\Boardroom\provider-homes.jsonl
 *
 * It is the evidence that Boardroom itself created a provider folder or file:
 * after every exclusive creation, one line with the new object's identity
 * (volume, file ID, creation time) and, for a file, its SHA-256 is appended
 * and flushed. An interrupted initialization continues only from objects this
 * record names; a name, an empty folder or a private access list is never
 * evidence.
 *
 * The first line names the Boardroom folder the record belongs to. Objects
 * appear in one fixed order per provider (home, marker, templates). A record
 * that is not exactly what this module writes is damaged: it is never
 * repaired, shortened or continued.
 *
 * Pure: no file-system access. The record holds no path, account name,
 * access list or provider content. It is an organizational safeguard against
 * mistakes, not a defence against programs running as the same user.
 */
import type { FileIdentity } from '../workroot/journal-schema.ts';
import { HOME_MARKER_FILE, TEMPLATES } from './templates.ts';
import { READINESS_PROVIDERS, type ReadinessProvider } from './types.ts';

export const HOME_RECORD_FILE = 'provider-homes.jsonl';
export const HOME_RECORD_SCHEMA = 'boardroom.provider-homes-record';
export const HOME_RECORD_VERSION = 1;
export const MAX_HOME_RECORD_BYTES = 64 * 1024;

export const PROVIDERS_OBJECT = 'providers';

export interface HomeObject {
  /** 'providers', '<provider>' or '<provider>/<file>'; also the name shown to the operator. */
  key: string;
  type: 'directory' | 'file';
}

export interface CreatedObject extends HomeObject {
  identity: FileIdentity;
  /** Files only. */
  sha256: string | null;
}

/** Everything initialization creates for one provider, in creation order. */
export function homeObjects(provider: ReadinessProvider): HomeObject[] {
  return [
    { key: PROVIDERS_OBJECT, type: 'directory' },
    { key: provider, type: 'directory' },
    ...[HOME_MARKER_FILE, ...TEMPLATES[provider].map((t) => t.fileName)].map((f): HomeObject => ({ key: `${provider}/${f}`, type: 'file' })),
  ];
}

export interface HomeRecord {
  appFolder: FileIdentity;
  created: ReadonlyMap<string, CreatedObject>;
  /** Number of lines, which is also the next sequence number. */
  lines: number;
}

const id = (x: FileIdentity): FileIdentity => ({ volumeSerial: x.volumeSerial, fileId: x.fileId, creationTime: x.creationTime });

export function startLine(appFolder: FileIdentity): string {
  return `${JSON.stringify({ seq: 0, kind: 'start', schema: HOME_RECORD_SCHEMA, version: HOME_RECORD_VERSION, appFolder: id(appFolder) })}\n`;
}

export function createdLine(seq: number, o: CreatedObject): string {
  return `${JSON.stringify({ seq, kind: 'created', object: o.key, type: o.type, identity: id(o.identity), sha256: o.sha256 })}\n`;
}

function validIdentity(x: unknown): x is FileIdentity {
  const v = x as FileIdentity | null;
  return typeof v === 'object' && v !== null && /^[0-9a-f]{1,16}$/.test(String(v.volumeSerial)) && /^[0-9a-f]{1,32}$/.test(String(v.fileId)) && /^[0-9]{1,20}$/.test(String(v.creationTime));
}

/** The record's content, or null when it is damaged. */
export function parseHomeRecord(bytes: Uint8Array): HomeRecord | null {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
  if (!text.endsWith('\n')) return null;
  const lines = text.slice(0, -1).split('\n');
  let appFolder: FileIdentity | null = null;
  const created = new Map<string, CreatedObject>();
  for (let seq = 0; seq < lines.length; seq++) {
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(lines[seq]!) as Record<string, unknown>;
    } catch {
      return null;
    }
    if (typeof j !== 'object' || j === null) return null;
    if (seq === 0) {
      if (!validIdentity(j.appFolder)) return null;
      appFolder = id(j.appFolder);
      // Comparing with the line this module would write checks every field, its form and its order at once.
      if (startLine(appFolder) !== `${lines[0]}\n`) return null;
      continue;
    }
    const known = READINESS_PROVIDERS.flatMap(homeObjects).find((o) => o.key === j.object);
    if (known === undefined || created.has(known.key) || !validIdentity(j.identity)) return null;
    if (known.type === 'file' ? !/^[0-9a-f]{64}$/.test(String(j.sha256)) : j.sha256 !== null) return null;
    const o: CreatedObject = { ...known, identity: id(j.identity), sha256: j.sha256 as string | null };
    if (createdLine(seq, o) !== `${lines[seq]}\n`) return null;
    // Creation order: everything before it in its provider's list is already recorded.
    const order = homeObjects((known.key === PROVIDERS_OBJECT ? READINESS_PROVIDERS[0]! : known.key.split('/')[0]) as ReadinessProvider);
    if (order.slice(0, order.findIndex((x) => x.key === known.key)).some((x) => !created.has(x.key))) return null;
    created.set(known.key, o);
  }
  return appFolder === null ? null : { appFolder, created, lines: lines.length };
}
