/**
 * The invented project of the first live investigation (Assignment 016D-1,
 * X1): a bakery's order software that never existed. It is read only from the
 * fixed list in manifest.json, file by file, with its hash; anything changed,
 * missing or added refuses. So X1 can never show another folder to a provider.
 *
 * Line ends are compared as LF, because a Windows checkout may have CRLF.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { byPath, digestOf, type FileFact, identityOf } from '../../src/projects/inspect.ts';
import { NO_SETTINGS } from '../../src/projects/rules.ts';
import { screenText } from '../../src/projects/screening.ts';
import { SnapshotStore } from '../../src/projects/snapshot-store.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_FOLDER = path.join(HERE, 'project');
export const PROJECT_NAME = 'Crumbline';
export const SOURCE_NAME = 'crumbline';
/** The project row of the experiment's own database. */
export const PROJECT_ID = `proj_${'16d1'.repeat(8)}`;
/** A fixed time, so the text to approve is the same on every PC. */
export const MADE_AT = '2026-12-30T12:00:00.000Z';

/** What Eric asks. It names no file, no expected result and no hint that something is wrong. */
export const X1_QUESTION =
  'We are preparing the yearly review of our cancellation conditions. Please find out how the Crumbline software decides, in daily operation, until when a customer can cancel an order without a fee and how much a late cancellation costs. ' +
  'Does this agree with what the bakery has decided and with what customers are told? Explain how you know, and what you could not determine from this project.';

export class MaterialChanged extends Error {}

interface Listed { path: string; sha256: string }
const lf = (b: Buffer): string => b.toString('utf8').replace(/\r\n/g, '\n');
const sha = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');

/** Every file below the folder as '/' paths. A link is never followed and counts as something added. */
function present(dir: string, rel = ''): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? present(path.join(dir, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`]));
}

export function readMaterial(folder: string = PROJECT_FOLDER, manifest: string = path.join(HERE, 'manifest.json')): { fact: FileFact; text: string }[] {
  const list = JSON.parse(fs.readFileSync(manifest, 'utf8')) as Listed[];
  const names = present(folder).sort();
  if (JSON.stringify(names) !== JSON.stringify(list.map((f) => f.path).sort())) throw new MaterialChanged('the files of the invented project are not the reviewed ones');
  return byPath(list.map((f) => ({ path: f.path, sha256: f.sha256 }))).map((f) => {
    const file = path.join(folder, ...f.path.split('/'));
    if (!fs.lstatSync(file).isFile()) throw new MaterialChanged(`not an ordinary file: ${f.path}`);
    const text = lf(fs.readFileSync(file));
    if (sha(text) !== f.sha256) throw new MaterialChanged(`changed: ${f.path}`);
    const s = screenText(text);
    if (s.withheld.length > 0) throw new MaterialChanged(`a line looks like a secret: ${f.path}`);
    return { fact: { path: f.path, size: Buffer.byteLength(text), hash: f.sha256, lines: s.lines, withheld: [] }, text };
  });
}

/** Snapshot 1 in memory. Nothing of it is written to the disk. */
export function materialStore(projectId: string = PROJECT_ID): SnapshotStore {
  const files = readMaterial();
  const facts = files.map((f) => f.fact);
  const identity = identityOf(SOURCE_NAME, NO_SETTINGS, facts);
  const store = SnapshotStore.open(':memory:', projectId, { create: true });
  const n = store.begin(
    { source: SOURCE_NAME, settings: NO_SETTINGS, identity, digest: digestOf(identity, facts, []), files: facts.length, textBytes: facts.reduce((s, f) => s + f.size, 0), listed: facts.length, withheld: 0 },
    MADE_AT,
  );
  store.add(n, files);
  store.finish(n, []);
  return store;
}
