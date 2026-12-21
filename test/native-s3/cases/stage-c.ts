/**
 * Stage C (EC-3a, Windows): native rows that set no permission and never
 * send `go` to a binary that can create a folder: S3-W22, W23, W27 (named
 * pipe, writer death, bootstrap contention) and S3-W30 (process query of a
 * test-variant helper that waits for `go` and is then released without
 * it). S3-W20 (`npm.cmd run test:all`) is a separate guide command.
 *
 * Every fixture is a registered base; the pipe names are fixture-only
 * random names (never the real user's writer pipe); every process ended
 * here is this run's own child, ended through its handle.
 */
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { NamedPipeWriterLock } from '../../../src/workroot/writer-lock.ts';
import { Blocked, type CaseContext, expect, HarnessError, type NativeCase } from '../support/case.ts';
import type { FixtureBase } from '../support/boundary.ts';
import { requireTier } from '../support/gate.ts';
import { adoptWorldObjects, childWorld, endOwnChild, prepareWorld, runHelperDirect, sleep, startOwnChild, TEST_PROCESS_ORACLE, testVariantLauncher } from '../support/native-env.ts';

/** Parses a child's single JSON line; a refusal is a harness error, never a product result. */
export function childLine(line: string | null): Record<string, unknown> {
  if (line === null) throw new HarnessError('the test-owned child printed nothing');
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(line) as Record<string, unknown>;
  } catch {
    throw new HarnessError('the test-owned child printed a malformed line');
  }
  if (typeof o.refused === 'string') throw new HarnessError(`the test-owned child refused: ${o.refused}`);
  return o;
}

export function childArgs(ctx: CaseContext, base: FixtureBase, extra: object): object {
  return { runDir: ctx.runDir, token: ctx.token, base: base.snapshot(), ...extra };
}

export const STAGE_C_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W22',
    stage: 'C',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3a');
      const digest = randomBytes(32).toString('hex');
      const held = await new NamedPipeWriterLock(digest).tryAcquire();
      expect(held.kind === 'acquired', `the first listener did not acquire the fixture pipe (${held.kind})`);
      try {
        const same = await new NamedPipeWriterLock(digest).tryAcquire();
        ctx.note(`second listener in the same process: ${same.kind}`);
        expect(same.kind === 'busy', 'a second listener on the same pipe name was not refused as busy (EADDRINUSE expected)');
        const presence = await new NamedPipeWriterLock(digest).probe();
        ctx.note(`presence probe while held: ${presence.kind}`);
        expect(presence.kind === 'active' || presence.kind === 'busy', 'the presence probe did not see the holder');
        const c = startOwnChild(childArgs(ctx, base!, { mode: 'try', lockDigest: digest }));
        const o = childLine(await c.firstLine);
        ctx.process('writer (try)', await c.exited.then(() => true));
        ctx.note(`other process: ${String(o.outcome)} after ${String(o.attempts)} attempts in ${String(o.elapsedMs)} ms`);
        expect(o.outcome === 'writer-busy', 'the other process was not refused writer-busy');
        expect(typeof o.elapsedMs === 'number' && o.elapsedMs >= 3_000 && o.elapsedMs <= 8_000, 'the bounded refusal did not take about 5 seconds');
      } finally {
        if (held.kind === 'acquired') await held.release();
      }
      const after = await new NamedPipeWriterLock(digest).probe();
      ctx.note(`presence after release: ${after.kind}`);
      expect(after.kind === 'none', 'the pipe is still present after release');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W23',
    stage: 'C',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3a');
      const digest = randomBytes(32).toString('hex');
      const c = startOwnChild(childArgs(ctx, base!, { mode: 'hold', lockDigest: digest }));
      const o = childLine(await c.firstLine);
      expect(o.held === true, `the writer child did not acquire the pipe (${String(o.kind)})`);
      const busy = await new NamedPipeWriterLock(digest).tryAcquire();
      expect(busy.kind === 'busy', 'the pipe was not busy while the child held it');
      const ended = await endOwnChild(c);
      ctx.process('writer (hold), ended by the test through its handle', ended);
      expect(ended, 'the writer child did not end within the bound');
      const t0 = Date.now();
      const again = await new NamedPipeWriterLock(digest).tryAcquire();
      ctx.note(`acquire after the holder ended: ${again.kind} (${Date.now() - t0} ms)`);
      expect(again.kind === 'acquired', 'the pipe was not free immediately after the holder ended');
      if (again.kind === 'acquired') await again.release();
      expect(fs.readdirSync(base!.path).length === 0, 'something was left in the fixture base (a pipe must leave no file)');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W27',
    stage: 'C',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3a');
      const w = await prepareWorld(base!);
      const args = childArgs(ctx, base!, { mode: 'bootstrap', world: childWorld(w) });
      const a = startOwnChild(args);
      const b = startOwnChild(args);
      const [oa, ob] = [childLine(await a.firstLine), childLine(await b.firstLine)];
      ctx.process('writer A (bootstrap)', await a.exited.then(() => true));
      ctx.process('writer B (bootstrap)', await b.exited.then(() => true));
      adoptWorldObjects(w, [], [a, b]);
      ctx.note(`A: ${String(oa.outcome)} (contract J ${String(oa.contractJ)}); B: ${String(ob.outcome)} (contract J ${String(ob.contractJ)})`);
      const outcomes = [oa.outcome, ob.outcome].sort();
      if (outcomes.some((x) => typeof x === 'string' && x.startsWith('error: contract J'))) throw new Blocked('contract J does not hold on the fixture chain; see stage B');
      expect(outcomes[0] === 'bootstrapped' && outcomes[1] === 'journal-existed', 'the two bootstraps were not serialized into one creation and one reuse');
      const names = fs.readdirSync(w.location.stateDir);
      expect(names.length === 1 && names[0] === 'work-root.jsonl', 'not exactly one journal file in the fixture state folder');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W30',
    stage: 'C',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3a');
      const t = base!.helperTarget('w30');
      if (!t.ok) throw new Error(t.reason);
      let live: Awaited<ReturnType<typeof TEST_PROCESS_ORACLE.query>> | null = null;
      let reported = '';
      const run = await runHelperDirect(testVariantLauncher(t.target, 'private', 'none'), null, {
        go: false,
        beforeGo: async (pid, ready) => {
          reported = ready.creationTime;
          live = await TEST_PROCESS_ORACLE.query(pid);
        },
      });
      base!.registerHelperResult('w30', 'private', run.result);
      if (run.blocked !== null) throw new Blocked(run.blocked);
      ctx.process('test-variant helper (released without go)', run.exitCode !== null);
      const l = live as Awaited<ReturnType<typeof TEST_PROCESS_ORACLE.query>> | null;
      ctx.note(`query while waiting: ${l === null ? 'none' : l.kind}${l !== null && l.kind === 'process' ? (l.creationTime === reported ? ' (creation time equals the ready line)' : ' (creation time DIFFERS from the ready line)') : ''}`);
      // 005B.3F.4A: the documented answer to input closed without go (PROTOCOL.md H5: not-authorized eof, exit 3) is read and recorded; observation only, no new pass condition.
      ctx.note(`helper exit ${String(run.exitCode)}; not-authorized answer ${run.notAuthorized ?? 'not read'}; streams ${run.completion}`);
      expect(l !== null && l.kind === 'process' && l.creationTime === reported, 'the live helper was not reported with the creation time it announced');
      await sleep(500);
      const gone = await TEST_PROCESS_ORACLE.query(run.pid!);
      ctx.note(`query after exit: ${gone.kind}${gone.kind === 'process' ? ` (a process with this ID exists; creation time ${gone.creationTime === reported ? 'equal: NOT ENDED' : 'differs: ID reused'})` : ''}`);
      expect(gone.kind === 'no-process' || (gone.kind === 'process' && gone.creationTime !== reported), 'the ended helper is still reported with its own creation time');
      ctx.note('process ID reuse: not provoked (observed only if it happens by chance)');
      let exists = true;
      try {
        fs.lstatSync(t.target);
      } catch {
        exists = false;
      }
      expect(!exists, 'a folder exists at the target although go was never sent');
      return { outcome: 'PASS' };
    },
  },
];
