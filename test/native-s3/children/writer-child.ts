/**
 * Test-owned writer process of the S3 native suite (Assignment 005B.3E,
 * S3.4): the second process of the multi-process rows (S3-W05, W12, W22 to
 * W24, W26 to W29). Started only by the native runner's cases, with the
 * current Node executable and no shell.
 *
 * It refuses to do anything unless all of these hold, so starting this
 * file any other way (test discovery, an editor, a typo) does nothing:
 *   - Windows, and not under the Node.js test runner;
 *   - argv[2] is a JSON request naming a run folder inside
 *     <repo>\diagnostics-output\native-s3\ whose gate.json holds the same
 *     random run token (written by the runner after its gate passed);
 *   - the fixture base still has the identity the parent registered
 *     (restoreFixtureBase), and every write passes the same runtime checks.
 *
 * It prints one JSON line with what it did and which objects it created
 * (the parent re-registers each from its own observation), except in the
 * waiting modes, which print one line and then wait to be ended by the
 * parent through its ChildProcess handle.
 */
import fs from 'node:fs';
import path from 'node:path';
import { probeContractJ } from '../../../src/readiness/journal-evidence.ts';
import { createWindowsProbe } from '../../../src/readiness/metadata-probe.ts';
import { workRootPathDigest } from '../../../src/readiness/work-root.ts';
import { runWorkRootTransaction, type Checkpoint } from '../../../src/workroot/creation.ts';
import { createProductionHelperLauncher, createTestVariantHelperLauncher } from '../../../src/workroot/helper-native.ts';
import { FileJournalStore, NODE_JOURNAL_FS } from '../../../src/workroot/journal-file.ts';
import { journalLocationAt } from '../../../src/workroot/journal-location.ts';
import { acquireBounded, NamedPipeWriterLock } from '../../../src/workroot/writer-lock.ts';
import { type BaseSnapshot, type Ledger, restoreFixtureBase } from '../support/boundary.ts';
import { guardedJournalFs, guardedWriteIo, registerJournaledRoot, REPO_ROOT, windowsBoundaryPorts, worldPorts, type FixtureWorld } from '../support/native-env.ts';

interface Request {
  runDir: string;
  token: string;
  mode: 'hold' | 'try' | 'bootstrap' | 'create' | 'crash' | 'torn' | 'wait-at';
  base: BaseSnapshot;
  world?: { workRoot: string; env: Record<string, string>; lockDigest: string; userSidDigest: string; profile: string; lad: string };
  lockDigest?: string;
  /** crash / wait-at: the checkpoint; crash 'during-marker' writes half the marker. */
  at?: Checkpoint | 'during-marker';
  helper?: { variant: 'production' } | { variant: 'test'; descriptor: 'private'; fault: 'pause-after-pin' };
}

function refuse(why: string): never {
  fs.writeSync(1, `${JSON.stringify({ refused: why })}\n`);
  process.exit(9);
}

const raw = process.argv[2];
if (process.platform !== 'win32') refuse('windows only');
if (process.env.NODE_TEST_CONTEXT !== undefined) refuse('never under the test runner');
if (raw === undefined) refuse('no request');
let req: Request;
try {
  req = JSON.parse(raw) as Request;
} catch {
  refuse('malformed request');
}
const outputRoot = path.join(REPO_ROOT, 'diagnostics-output', 'native-s3');
if (path.dirname(req.runDir) !== outputRoot) refuse('run folder outside the native output folder');
let gate: { token?: string };
try {
  gate = JSON.parse(fs.readFileSync(path.join(req.runDir, 'gate.json'), 'utf8')) as { token?: string };
} catch {
  refuse('no gate file for this run');
}
if (typeof gate.token !== 'string' || gate.token.length < 32 || gate.token !== req.token) refuse('run token mismatch');

const ports = windowsBoundaryPorts();
/**
 * A-025-02: right after each object this child proves it created (its own
 * exclusive creation, or the helper identity in its journal), one evidence
 * line goes to the parent synchronously, before anything else happens, so
 * the evidence survives a crash or termination that follows.
 */
const evidenceLedger: Ledger = {
  append: (e) => {
    if (e.event === 'object-registered' && e.provenance === 'created' && e.kind !== 'junction') fs.writeSync(1, `${JSON.stringify({ evidence: { rel: e.rel, kind: e.kind, identity: e.identity } })}\n`);
  },
};
const restored = restoreFixtureBase(req.base, ports, evidenceLedger);
if (!restored.ok) refuse(`fixture base check failed: ${restored.reason}`);
const base = restored.base;
const created = (): { rel: string; kind: string }[] => base.registered().filter((o) => !req.base.objects.some((x) => x.rel === o.rel)).map((o) => ({ rel: o.rel, kind: o.kind }));
const say = (o: object): void => {
  fs.writeSync(1, `${JSON.stringify({ ...o, created: created() })}\n`);
};
const waitForever = (): void => {
  setInterval(() => undefined, 60_000);
};

const lockDigest = req.world?.lockDigest ?? req.lockDigest;
if (lockDigest === undefined) refuse('no lock name');
const lock = new NamedPipeWriterLock(lockDigest);

if (req.mode === 'hold') {
  const r = await lock.tryAcquire();
  say({ held: r.kind === 'acquired', kind: r.kind, ...(r.kind === 'error' ? { code: r.code } : {}) });
  waitForever();
} else if (req.mode === 'try') {
  const t0 = Date.now();
  const r = await acquireBounded(lock, (ms) => new Promise((res) => setTimeout(res, ms)));
  if (r.kind === 'held') await r.release();
  say({ outcome: r.kind, attempts: r.attempts, elapsedMs: Date.now() - t0, ...(r.kind === 'writer-lock-unavailable' ? { code: r.code } : {}) });
  process.exit(0);
} else {
  const w = req.world;
  if (w === undefined) refuse('no world');
  const l = journalLocationAt(w.lad, w.profile, 'win32');
  if (!l.ok) refuse('journal location refused');
  const world: FixtureWorld = { base, workRoot: w.workRoot, env: w.env, location: l.location, lockDigest: w.lockDigest, userSidDigest: w.userSidDigest };
  if (req.mode === 'bootstrap') {
    const probe = createWindowsProbe({ systemRoot: process.env.SystemRoot ?? 'C:\\Windows', parentEnv: process.env });
    const store = new FileJournalStore({ location: l.location, chainVerdict: () => probeContractJ(probe, l.location), mayCreateFolders: true, fsOps: guardedJournalFs(base) });
    const a = await acquireBounded(lock, (ms) => new Promise((res) => setTimeout(res, ms)));
    if (a.kind !== 'held') {
      say({ outcome: a.kind });
      process.exit(0);
    }
    let result = 'bootstrapped';
    const j = await store.contractJ(); // recorded; the store's own bootstrap checks contract J before every step
    try {
      await store.ensureFolders();
      if ((await store.read()) === null) await store.createExclusive();
      else result = 'journal-existed';
    } catch (e) {
      result = `error: ${(e as Error).message.slice(0, 120)}`;
    }
    await a.release();
    say({ outcome: result, contractJ: j.status });
    process.exit(0);
  }
  const target = w.workRoot;
  const h = req.helper ?? { variant: 'production' as const };
  // 005B.3F.2: a child only ever asks the test variant for the private descriptor (the type says so; checked at run time too).
  if (h.variant === 'test' && h.descriptor !== 'private') refuse('a writer child may start the test variant only with the private descriptor');
  // 008A (4C-4, P-b): only the fault S3-W24 needs; exit-after-create and bad-output leave folders nobody can prove created.
  if (h.variant === 'test' && h.fault !== 'pause-after-pin') refuse('a writer child may start the test variant only with the pause-after-pin fault');
  const launched = h.variant === 'production' ? createProductionHelperLauncher(target, process.env) : createTestVariantHelperLauncher(target, { descriptor: h.descriptor, fault: h.fault }, process.env);
  if (!launched.ok) refuse(`helper not usable: ${launched.reason}`);
  // Registers the helper's folder as soon as it exists (with the journal's workroot-created identity, A-025-02),
  // so C5/C6 writes pass the boundary's parent check.
  const register = (name: Checkpoint): void => {
    if (name === 'after-created' || name === 'after-result') registerJournaledRoot(world, path.win32.basename(target), h.variant === 'production' ? 'private' : h.descriptor);
  };
  let writeIo = guardedWriteIo(base);
  if (req.mode === 'crash' && req.at === 'during-marker') {
    // The marker is opened exclusively and its identity reported (evidence line) before half of it is written.
    writeIo = guardedWriteIo(base, {
      content: (fd, bytes) => {
        fs.writeSync(fd, bytes, 0, Math.floor(bytes.length / 2));
        fs.fsyncSync(fd);
        say({ crashed: 'during-marker' });
        process.exit(70);
      },
    });
  }
  let journalFs = guardedJournalFs(base);
  if (req.mode === 'torn') {
    journalFs = guardedJournalFs(base, {
      ...NODE_JOURNAL_FS,
      write: (fd, buf, off, len) => {
        const half = Math.max(1, Math.floor(len / 2));
        NODE_JOURNAL_FS.write(fd, buf, off, half);
        NODE_JOURNAL_FS.fsync(fd);
        say({ crashed: 'torn-append', wrote: half, of: len });
        process.exit(70);
      },
    });
  }
  const p = worldPorts(world, launched.launcher, launched.c0, {
    write: writeIo,
    journalFs,
    checkpoint: (name) => {
      register(name);
      if (req.mode === 'crash' && req.at === name) {
        say({ crashed: name });
        process.exit(70);
      }
      if (req.mode === 'wait-at' && req.at === name) {
        say({ waiting: name });
        waitForever();
        return new Promise<void>(() => undefined);
      }
      return undefined;
    },
  });
  const digest = workRootPathDigest(target, 'win32');
  if (digest === null) refuse('no path digest');
  const r = await runWorkRootTransaction(p, { pathDigest: digest });
  say({ outcome: r.outcome, operation: r.operation, refusal: r.refusal, stop: r.stop?.cause ?? null, r: r.classification?.r ?? null, appended: r.appended.map((a) => a.kind) });
  process.exit(0);
}
