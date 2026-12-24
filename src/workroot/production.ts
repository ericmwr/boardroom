/**
 * The one production composition of work-root creation (Assignment 009B,
 * S4; owner decisions S4-1 to S4-4). Used only by `npm run workroot`
 * (tools/workroot/run.ts).
 *
 *   previewWorkRoot   read-only. Its journal store has no permission to
 *                     create, its helper cannot start and its write port
 *                     refuses, so it cannot change anything; it runs the
 *                     same observations and the same pure rules as the
 *                     creation, so what it reports is what a creation
 *                     would decide at that moment.
 *   createWorkRoot    one writer transaction (creation.ts) with the private
 *                     bootstrap (app-folder.ts). The transaction itself
 *                     re-establishes every condition under the writer lock;
 *                     nothing from the preview is trusted.
 *
 * Only a new creation is offered. An interrupted creation is refused, never
 * continued (S4-4: manual procedure). No provider module is reachable from
 * here (s47).
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createEnvView, type EnvView } from '../readiness/env-access.ts';
import { homePath, providersRootLocation } from '../readiness/homes.ts';
import { observeJournalChain } from '../readiness/journal-evidence.ts';
import { createWindowsProbe, type MetadataProbe, NULL_PROBE } from '../readiness/metadata-probe.ts';
import { READINESS_PROVIDERS } from '../readiness/types.ts';
import { lexicalCheck, NATIVE_WORK_ROOT_IO, type WorkRootIo, workRootPathDigest } from '../readiness/work-root.ts';
import { type AppFolderIo, createAppFolderBootstrap, type OwnFolderForm, ownFolderForms } from './app-folder.ts';
import { evaluateC0, runWorkRootTransaction, type TransactionResult, type WorkRootPorts } from './creation.ts';
import { createProductionHelperLauncher, type SpawnFunction } from './helper-native.ts';
import type { HelperLauncher } from './helper-protocol.ts';
import { buildWorkRootPorts, NODE_WORK_ROOT_WRITE_IO, type WorkRootWriteIo } from './integration.ts';
import { analyzeJournal } from './journal.ts';
import { FileJournalStore, type JournalFsOps } from './journal-file.ts';
import { type JournalLocation, productionJournalLocation } from './journal-location.ts';
import { identityEquals, sha256Hex } from './journal-schema.ts';
import { type Classification, classifyPath, type DiskObservation, selectPath } from './replay.ts';
import { type LockProvider, productionWriterLock } from './writer-lock.ts';

export interface WorkRootInputs {
  /** The explicit --work-root value. There is no default. */
  workRoot: string;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  repoRoot: string;
  nodeVersion: string;
}

/** Test only: confined fixtures replace the operating-system parts. The command's own entry point never supplies any of these. */
export interface ProductionHooks {
  probe?: MetadataProbe;
  workRootIo?: WorkRootIo;
  write?: WorkRootWriteIo;
  lock?: (userSidDigest: string) => LockProvider;
  spawn?: SpawnFunction;
  appFolderLauncher?: (target: string) => HelperLauncher | null;
  appFolderIo?: AppFolderIo;
  realpath?: (p: string) => string;
  journalFs?: JournalFsOps;
  sleep?: (ms: number) => Promise<void>;
  newRootId?: () => string;
  checkpoint?: WorkRootPorts['checkpoint'];
}

export interface PreviewCheck {
  name: string;
  result: 'OK' | 'REFUSED' | 'UNKNOWN';
  /** Plain sentence without a path, a SID or journal content. */
  text: string;
}

export interface WorkRootPreview {
  /** CAN_CREATE only when every check is OK and the path needs a new creation. */
  state: 'CAN_CREATE' | 'ALREADY_CREATED' | 'REFUSED';
  checks: PreviewCheck[];
  /** Ownership facts, also needed by the manual recovery procedure. Null when not established. */
  ownership: {
    journal: string;
    records: number;
    state: string;
    finding: string;
    folder: DiskObservation['path'];
    identityMatchesJournal: boolean | null;
    contents: string | null;
  } | null;
}

const NATIVE_APP_FOLDER_IO: AppFolderIo = { bigLstat: (p) => fs.lstatSync(p, { bigint: true }), readdir: (p) => fs.readdirSync(p) };

const refuseWrite = (): never => {
  throw new Error('the preview never writes');
};
const PREVIEW_WRITE: WorkRootWriteIo = { mkdirExclusive: refuseWrite, createExclusiveFile: refuseWrite };
const PREVIEW_HELPER: HelperLauncher = { spawn: async () => refuseWrite() };

interface Parts {
  view: EnvView;
  probe: MetadataProbe;
  loc: JournalLocation;
  launcher: ReturnType<typeof createProductionHelperLauncher>;
  digest: string;
}

function createProbe(i: WorkRootInputs, view: EnvView, h: ProductionHooks): MetadataProbe {
  const systemRoot = view.get('SYSTEMROOT');
  return h.probe ?? (i.platform === 'win32' && systemRoot !== undefined ? createWindowsProbe({ systemRoot, parentEnv: i.env }) : NULL_PROBE);
}

/** The verified helper for the Boardroom folder itself, or null. Nothing is started. */
function appFolderLauncher(h: ProductionHooks, view: EnvView, target: string): HelperLauncher | null {
  if (h.appFolderLauncher !== undefined) return h.appFolderLauncher(target);
  const l = createProductionHelperLauncher(target, { SystemRoot: view.get('SYSTEMROOT') });
  return l.ok ? l.launcher : null;
}

/** The orchestrator's ports for one mode; the separation inputs (V5, V8) are the ones readiness uses. */
function portsFor(i: WorkRootInputs, h: ProductionHooks, p: Parts, mode: 'preview' | 'create'): WorkRootPorts {
  if (!p.launcher.ok) throw new Error('the helper was not verified');
  const root = providersRootLocation({ platform: i.platform, env: p.view, homeDir: i.homeDir, repoRoot: i.repoRoot }).root;
  const observe = () => observeJournalChain(p.probe, p.loc);
  const store = new FileJournalStore({
    location: p.loc,
    chainVerdict: async () => (await observe())?.verdict.evidence ?? { status: 'uncertain', reason: 'probe-unavailable' },
    ...(h.journalFs !== undefined ? { fsOps: h.journalFs } : {}),
    ...(mode === 'create' ? { bootstrap: createAppFolderBootstrap({ location: p.loc, observe, io: h.appFolderIo ?? NATIVE_APP_FOLDER_IO, launcher: appFolderLauncher(h, p.view, p.loc.folders[0]!) }) } : {}),
  });
  const ports = buildWorkRootPorts({
    workRoot: i.workRoot,
    env: p.view,
    profileDir: p.view.get('USERPROFILE') ?? i.homeDir,
    repoRoot: i.repoRoot,
    providersRoot: root,
    homePaths: root === null ? [] : READINESS_PROVIDERS.map((x) => homePath(root, x)),
    probe: p.probe,
    io: h.workRootIo ?? NATIVE_WORK_ROOT_IO,
    write: mode === 'create' ? (h.write ?? NODE_WORK_ROOT_WRITE_IO) : PREVIEW_WRITE,
    store,
    lock: (h.lock ?? ((d) => productionWriterLock(i.platform, d)))(p.digest),
    helper: mode === 'create' ? p.launcher.launcher : PREVIEW_HELPER,
    helperC0: p.launcher.c0,
    currentUserSidDigest: p.digest,
    newRootId: h.newRootId ?? randomUUID,
    ...(h.sleep !== undefined ? { sleep: h.sleep } : {}),
  });
  return {
    ...ports,
    // S4-4: an interrupted creation is never continued by this command.
    observeResume: async () => {
      throw new Error('continuing an interrupted creation is not offered');
    },
    ...(h.checkpoint !== undefined ? { checkpoint: h.checkpoint } : {}),
  };
}

const FORM: Record<OwnFolderForm, (name: string) => { result: PreviewCheck['result']; text: string }> = {
  absent: (n) => ({ result: 'OK', text: `${n} does not exist; creation would make it private from its first moment.` }),
  'meets-contract': (n) => ({ result: 'OK', text: `${n} exists, is private and passes its permissions on to what is created in it.` }),
  refused: (n) => ({ result: 'REFUSED', text: `${n} exists, but its permissions are not exactly the private, inheritable form Boardroom creates. Boardroom does not change permissions and does not use it.` }),
  'not-established': (n) => ({ result: 'UNKNOWN', text: `The permissions of ${n} could not be established.` }),
};

const classText = (c: Classification): string => `${c.r}${c.d === null ? '' : `/${c.d}`} (${c.finding})`;

/** The checks that need no Windows call, then the first probe run (token and journal chain). */
async function establish(i: WorkRootInputs, h: ProductionHooks, checks: PreviewCheck[]): Promise<Parts | null> {
  const add = (name: string, ok: boolean, good: string, bad: string, result: PreviewCheck['result'] = 'REFUSED'): boolean => {
    checks.push({ name, result: ok ? 'OK' : result, text: ok ? good : bad });
    return ok;
  };
  const view = createEnvView(i.env, i.platform);
  const missing = ['LOCALAPPDATA', 'USERPROFILE', 'SYSTEMROOT'].filter((n) => (view.get(n) ?? '') === '');
  const major = /^v(\d+)\./.exec(i.nodeVersion)?.[1];
  if (!add('Environment', i.platform === 'win32' && major === '24' && missing.length === 0, 'Windows, Node.js 24 and the needed folder variables are present.', i.platform !== 'win32' ? 'This command works on Windows only.' : major !== '24' ? 'Node.js 24 is required.' : `Not set: ${missing.join(', ')}.`)) return null;
  const lex = lexicalCheck(i.workRoot, i.platform);
  if (!add('Location text', lex.ok, 'The path is a plain local drive path.', `${lex.rule ?? 'V1'}: ${lex.reason}`)) return null;
  const l = productionJournalLocation(i.platform, (n) => view.get(n), i.homeDir);
  if (!l.ok) {
    checks.push({ name: 'Journal location', result: 'REFUSED', text: `The journal location is not usable (${l.reason}).` });
    return null;
  }
  const launcher = createProductionHelperLauncher(i.workRoot, { SystemRoot: view.get('SYSTEMROOT') }, h.spawn === undefined ? {} : { spawn: h.spawn });
  if (!add('Creation helper', launcher.ok, 'The helper file matches its reviewed SHA-256 identity (it was not started).', `The helper file was not accepted (${launcher.ok ? '' : launcher.reason}).`)) return null;
  const probe = createProbe(i, view, h);
  const o = await observeJournalChain(probe, l.location);
  if (o === null || o.token === null) {
    checks.push({ name: 'Session', result: 'UNKNOWN', text: 'The current session could not be read, so nothing is assumed.' });
    return null;
  }
  if (!add('Session', !o.token.elevated, 'A normal (not elevated) session.', 'This window is elevated ("Run as administrator"). Use a normal window.')) return null;
  const e = o.verdict.evidence;
  checks.push({ name: 'Journal permissions', result: e.status === 'holds' ? 'OK' : e.status === 'fails' ? 'REFUSED' : 'UNKNOWN', text: `${o.verdict.detail}${e.status === 'holds' ? '' : ` (${e.reason})`}` });
  const forms = ownFolderForms(l.location, o.guard, o.token);
  if (e.status === 'holds') {
    checks.push({ name: 'Boardroom folder', ...FORM[forms.app]('The Boardroom folder') });
    checks.push({ name: 'State folder', ...FORM[forms.state]('The state folder') });
    if (forms.app === 'absent') {
      add('Boardroom folder path', appFolderLauncher(h, view, l.location.folders[0]!) !== null, 'The helper accepts the path of the Boardroom folder (it was not started).', 'The path of the Boardroom folder is longer than the helper accepts (100 characters) or not a plain drive path.');
      // The helper refuses a path that is not the folder's own final path; say so before anything starts.
      let real: string | null;
      try {
        real = (h.realpath ?? fs.realpathSync.native)(l.location.anchor);
      } catch {
        real = null;
      }
      add('Local folder path', real !== null && real.toLowerCase() === l.location.anchor.toLowerCase(), 'The path of the local application data folder is its own final path.', 'The local application data folder is reached through a short name, link or substituted drive.');
    }
  }
  return { view, probe, loc: l.location, launcher, digest: sha256Hex(o.token.userSid) };
}

/** Read-only. Any doubt gives REFUSED, with the check that caused it. */
export async function previewWorkRoot(i: WorkRootInputs, h: ProductionHooks = {}): Promise<WorkRootPreview> {
  return (await examine(i, h)).preview;
}

async function examine(i: WorkRootInputs, h: ProductionHooks): Promise<{ preview: WorkRootPreview; parts: Parts | null }> {
  const checks: PreviewCheck[] = [];
  const parts = await establish(i, h, checks);
  const allOk = (): boolean => checks.every((c) => c.result === 'OK');
  if (parts === null || !checks.some((c) => c.name === 'Journal permissions' && c.result === 'OK')) return { preview: { state: 'REFUSED', checks, ownership: null }, parts };

  const ports = portsFor(i, h, parts, 'preview');
  const presence = await ports.lock.probe();
  checks.push(presence.kind === 'none' ? { name: 'Other writer', result: 'OK', text: 'No other work-root creation is running.' } : { name: 'Other writer', result: presence.kind === 'error' ? 'UNKNOWN' : 'REFUSED', text: presence.kind === 'error' ? 'It could not be established whether another creation is running.' : 'Another work-root creation is running.' });

  let bytes: Uint8Array | null = null;
  let readable = true;
  try {
    bytes = await ports.store.read();
  } catch {
    readable = false;
  }
  if (!readable) {
    checks.push({ name: 'Journal', result: 'UNKNOWN', text: 'The journal could not be read as one unchanged file.' });
    return { preview: { state: 'REFUSED', checks, ownership: null }, parts };
  }
  const analysis = analyzeJournal({ contractJ: { status: 'holds' }, bytes, currentUserSidDigest: parts.digest, now: ports.now() });
  const usable = (analysis.state === 'ABSENT' || analysis.state === 'TRUSTED') && analysis.clock === 'consistent';
  checks.push({ name: 'Journal', result: usable ? 'OK' : 'REFUSED', text: analysis.state === 'ABSENT' ? 'There is no journal yet.' : usable ? `The journal is intact (${analysis.records.length} records).` : `The journal cannot be used (${analysis.state}${analysis.reason === null ? '' : `, ${analysis.reason}`}${analysis.clock === 'consistent' ? '' : ', record times are inconsistent'}). It is left exactly as it is.` });

  const selection = selectPath(analysis, workRootPathDigest(i.workRoot, i.platform)!);
  const disk = await ports.observeDisk();
  const c = await classifyPath(selection, disk, ports.oracle);
  const created = selection.kind === 'live' ? selection.root.created : null;
  const ownership: WorkRootPreview['ownership'] = {
    journal: analysis.state,
    records: analysis.records.length,
    state: `${c.r}${c.d === null ? '' : `/${c.d}`}`,
    finding: c.finding,
    folder: disk.path,
    identityMatchesJournal: disk.path === 'present' && created !== null ? identityEquals(disk.identity, created.identity) : null,
    contents: disk.path === 'present' ? `marker ${disk.marker.state}, attempts folder ${disk.attempts.state}, other entries ${disk.otherEntries}` : null,
  };
  const preview = (state: WorkRootPreview['state']): WorkRootPreview => ({ state, checks, ownership });
  if (c.status === 'OK') {
    checks.push({ name: 'Work root', result: 'OK', text: `Already created by Boardroom and complete: ${classText(c)}.` });
    return { preview: preview(allOk() ? 'ALREADY_CREATED' : 'REFUSED'), parts };
  }
  if (disk.path === 'uncertain') {
    checks.push({ name: 'Work root', result: 'REFUSED', text: `The path could not be cleared for use: ${disk.reason}` });
    return { preview: preview('REFUSED'), parts };
  }
  if (c.continuation !== 'new-creation') {
    const interrupted = c.continuation !== 'none' || c.status === 'INCOMPLETE';
    checks.push({ name: 'Work root', result: 'REFUSED', text: `${interrupted ? 'An earlier creation was interrupted. It is not continued automatically; use the written recovery procedure' : c.r === 'R2' ? 'A folder already exists there that Boardroom cannot prove it created. It is never adopted, changed or removed' : 'The path is not free for a new creation'}: ${classText(c)}.` });
    return { preview: preview('REFUSED'), parts };
  }
  const c0 = evaluateC0(await ports.observeC0(), parts.digest);
  checks.push({ name: 'Work root', result: c0.ok ? 'OK' : 'REFUSED', text: c0.ok ? `The path is free, and its drive, parent folders and separation rules (including V5 and V8) pass: ${classText(c)}.` : `The path does not qualify (${c0.reason}${c0.detail === undefined ? '' : `, ${c0.detail}`}).` });
  return { preview: preview(allOk() ? 'CAN_CREATE' : 'REFUSED'), parts };
}

export type CreationOutcome = { started: false; preview: WorkRootPreview; reason: 'not-creatable' | 'source-changed' } | { started: true; preview: WorkRootPreview; result: TransactionResult };

/**
 * One creation. `confirmSource` is asked once more immediately before the
 * transaction: the running source must still be the confirmed one.
 */
export async function createWorkRoot(i: WorkRootInputs, confirmSource: () => boolean, h: ProductionHooks = {}): Promise<CreationOutcome> {
  const { preview, parts } = await examine(i, h);
  if (preview.state !== 'CAN_CREATE' || parts === null) return { started: false, preview, reason: 'not-creatable' };
  if (!confirmSource()) return { started: false, preview, reason: 'source-changed' };
  const result = await runWorkRootTransaction(portsFor(i, h, parts, 'create'), { pathDigest: workRootPathDigest(i.workRoot, i.platform)! });
  return { started: true, preview, result };
}
