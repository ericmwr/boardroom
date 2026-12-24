/**
 * Stage D (EC-3b, Windows; needs E-2 (ii) and the native-run
 * authorization): rows that run the complete S3 writer routine (C0 to C6)
 * on fixture work roots with the real ports: the S2 validator and the
 * read-only probe for every observation, the pinned helper, the file
 * journal store on a fixture journal and the named-pipe lock under a
 * fixture-only name: S3-W05, W12 (parts b to e), W13, W25, W26, W28, W29
 * and, always last, W24.
 *
 * Assignment 008A (owner decision 4C-4, P-b): W12 part a (exit-after-create)
 * and W14 (bad-output) are simulation-only; W24 is the only case that
 * declares a preserved object and runs last (STAGE_D_LAST_CASE; s42).
 *
 * Only the environment anchors are fixture values (implementation record
 * section 5.4): the separation rules are evaluated against a fixture
 * profile, because the fixtures live inside the real profile on purpose.
 * For the same reason the instruction-name rule (V8) is not evaluated in
 * the folders above the run container (008F, support/fixture-io.ts).
 *
 * A C0 refusal caused by the real chain above %TEMP% (ancestor rights or
 * owners) is reported BLOCKED with its reason, not FAIL: it is an
 * environmental precondition that stage B reports in advance.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { workRootPathDigest } from '../../../src/readiness/work-root.ts';
import { runWorkRootTransaction, type TransactionResult } from '../../../src/workroot/creation.ts';
import { createProductionHelperLauncher, createTestVariantHelperLauncher, type TestVariantOptions } from '../../../src/workroot/helper-native.ts';
import { Blocked, type CaseContext, expect, HarnessError, type NativeCase } from '../support/case.ts';
import { currentLedger } from '../support/processes.ts';
import { classOfRefusal, refusedBeforeStarting, type WriterFacts } from '../support/failure-class.ts';
import { describeJournal, journalText } from '../support/journal-state.ts';
import { claimAssertion, creditW24Claims, runW24Scenario } from '../support/w24-evidence.ts';
import { requireTier } from '../support/gate.ts';
import { guardDescriptor } from '../support/descriptor-guard.ts';
import { adoptWorldObjects, childWorld, registerJournaledRoot, endOwnChild, type FixtureWorld, fixtureReadiness, journalBytes, journalHelperRecords, prepareWorld, queryRecordedHelper, sibling, sleep, startOwnChild, worldPorts } from '../support/native-env.ts';
import { childArgs, childLine } from './stage-c.ts';

type Variant = { variant: 'production' } | { variant: 'test'; descriptor: 'private'; fault: TestVariantOptions['fault'] };

/** One writer transaction in this process; registers whatever it created. */
async function transaction(w: FixtureWorld, v: Variant = { variant: 'production' }): Promise<TransactionResult> {
  const name = path.win32.basename(w.workRoot);
  const l = v.variant === 'production' ? createProductionHelperLauncher(w.workRoot, process.env) : (guardDescriptor(v.descriptor), createTestVariantHelperLauncher(w.workRoot, { descriptor: v.descriptor, fault: v.fault }, process.env));
  if (!l.ok) throw new Error(`helper not usable: ${l.reason}`);
  const ports = worldPorts(w, l.launcher, l.c0, {
    checkpoint: (n) => {
      // A-025-02: the work root is registered with the journal's workroot-created identity (the helper's own result).
      // 008F (F-008F-2): only once that record exists; at after-result there is no evidence yet.
      if (n === 'after-created') registerJournaledRoot(w, name, 'private');
    },
  });
  const digest = workRootPathDigest(w.workRoot, 'win32');
  if (digest === null) throw new Error('no path digest');
  try {
    return await runWorkRootTransaction(ports, { pathDigest: digest });
  } finally {
    registerJournaledRoot(w, name, 'private');
    adoptWorldObjects(w, [name]);
  }
}

/** 008F: the precise reason behind a refusal or stop (fixed rule texts and codes, no paths; the report is sanitized as well). */
function reasonOf(o: { refusalDetail?: unknown; stopDetail?: unknown }): string {
  const parts = [o.refusalDetail, o.stopDetail].filter((x): x is string => typeof x === 'string' && x !== '').map((x) => x.slice(0, 300));
  return parts.length === 0 ? '' : ` [${parts.join('; ')}]`;
}

function summary(r: TransactionResult): string {
  return `${r.outcome}${r.refusal !== null ? ` ${r.refusal}` : ''}${r.stop !== null ? ` stop ${r.stop.cause}` : ''}${reasonOf({ refusalDetail: r.refusalDetail, stopDetail: r.stop?.detail })}; T6 ${r.classification?.r ?? '-'}; records ${r.appended.map((a) => a.kind.replace('workroot-', '')).join(',') || 'none'}`;
}

/** 008F.1: the facts the failure class is judged from (a child's report already has this form). */
const facts = (r: TransactionResult): WriterFacts => ({ outcome: r.outcome, refusal: r.refusal, refusalDetail: r.refusalDetail, r: r.classification?.r ?? null, appended: r.appended.map((a) => a.kind) });

/** 008F: the same account of a transaction a test-owned writer child reported. */
function childSummary(o: Record<string, unknown>): string {
  if (typeof o.crashed === 'string') return `stopped at ${o.crashed}`;
  if (typeof o.waiting === 'string') return `waiting at ${o.waiting}`;
  return `${String(o.outcome)}${typeof o.refusal === 'string' ? ` ${o.refusal}` : ''}${typeof o.stop === 'string' ? ` stop ${o.stop}` : ''}${reasonOf(o)}; T6 ${String(o.r ?? '-')}`;
}

/** 008F: a writer child that was refused before the state the case needs (C0 or bootstrap: BLOCKED, with the child's own detail). */
function childBlockedByPreflight(o: Record<string, unknown>): void {
  if (o.outcome === 'refused' && typeof o.refusal === 'string') blockedByPreflight({ outcome: 'refused', refusal: o.refusal as TransactionResult['refusal'], refusalDetail: typeof o.refusalDetail === 'string' ? o.refusalDetail : null });
}

/** A C0 refusal from the real chain is an environmental precondition (BLOCKED), not a product failure. */
function blockedByPreflight(r: Pick<TransactionResult, 'outcome' | 'refusal' | 'refusalDetail'>): void {
  if (r.outcome === 'refused' && r.refusal !== null && r.refusal.startsWith('c0-') && r.refusal !== 'c0-target-exists') throw new Blocked(`C0 preflight refused (${r.refusal}${r.refusalDetail !== null ? `: ${r.refusalDetail}` : ''}); see stage B`);
  if (r.outcome === 'refused' && r.refusal === 'bootstrap-failed') throw new Blocked(`the fixture journal could not be bootstrapped (contract J on the fixture chain${r.refusalDetail !== null ? `: ${r.refusalDetail}` : ''}); see stage B`);
}

async function readyWorld(ctx: CaseContext, w: FixtureWorld): Promise<void> {
  const r = await transaction(w);
  ctx.note(`creation ${path.win32.basename(w.workRoot)}: ${summary(r)}`);
  blockedByPreflight(r);
  expect(r.outcome === 'ready', 'the fixture creation did not reach ready', classOfRefusal(facts(r)));
}

const sha = (b: Buffer | null): string => (b === null ? 'absent' : createHash('sha256').update(b).digest('hex'));

/** 008A (4C-4, P-b): the case that must run last in stage D, and the only one that may declare a preserved object. */
export const STAGE_D_LAST_CASE = 'S3-W24';

export const STAGE_D_ROUTINE_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W05',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      const args = childArgs(ctx, base!, { mode: 'create', world: childWorld(w) });
      const a = startOwnChild(args);
      const b = startOwnChild(args);
      const [oa, ob] = [childLine(await a.firstLine), childLine(await b.firstLine)];
      ctx.process('writer A', await a.exited.then(() => true));
      ctx.process('writer B', await b.exited.then(() => true));
      adoptWorldObjects(w, undefined, [a, b]);
      ctx.note(`A: ${childSummary(oa)}`);
      ctx.note(`B: ${childSummary(ob)}`);
      const rec = journalText(journalBytes(w));
      const created = rec.kinds.filter((k) => k === 'workroot-created').length;
      ctx.note(`journal: ${describeJournal(rec)}`);
      for (const o of [oa, ob]) if (String(o.refusal).startsWith('c0-')) childBlockedByPreflight(o);
      const ready = [oa, ob].filter((o) => o.outcome === 'ready').length;
      // 008F.1: the safety-critical facts first; only "both writers were refused before starting" is continuable.
      expect(rec.state !== 'torn-tail' && rec.state !== 'malformed-line', 'an interleaved or partial line in the journal');
      expect(ready <= 1 && created <= 1, 'more than one creation');
      expect(ready === 1, 'not exactly one creation reached ready', rec.kinds.length === 0 ? classOfRefusal(oa, ob) : 'safety-critical');
      expect(created === 1, 'not exactly one workroot-created record');
      expect(rec.state === 'whole', 'an interleaved or partial line in the journal');
      const rd = await fixtureReadiness(w);
      ctx.note(`readiness: ${rd.status}, journal ${rd.trust}, ${rd.r ?? '-'}`);
      expect(rd.trust === 'TRUSTED' && rd.status === 'OK', 'the journal is not TRUSTED or the root is not OK');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W12',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      // 008A (4C-4, P-b): part (a), the exit-after-create fault, is simulation-only (S3-L07). It left a folder
      // whose creation the suite cannot prove by design, so it is no longer created natively; nothing here is
      // declared for preservation.
      ctx.excluded('part a (exit-after-create, R2 from the disk): moved to simulation by 4C-4 P-b (008A); simulation-only (S3-L07)');
      // (b) to (e): a test-owned writer stops at a named point.
      const points: [string, string, (r: Awaited<ReturnType<typeof fixtureReadiness>>) => boolean][] = [
        ['w12b', 'after-intent', (r) => r.r === 'R1' && r.status === 'ABSENT'],
        ['w12c', 'after-created', (r) => r.r === 'R3a' && r.status === 'INCOMPLETE'],
        ['w12d', 'during-marker', (r) => r.status === 'INCOMPLETE' && r.d === 'D7'],
        ['w12e', 'after-marker', (r) => r.r === 'R4' && r.status === 'INCOMPLETE'],
      ];
      for (const [name, at, ok] of points) {
        const ws = sibling(w, name);
        const c = startOwnChild(childArgs(ctx, base!, { mode: 'crash', at, world: childWorld(ws) }));
        const o = childLine(await c.firstLine);
        ctx.process(`writer stopping at ${at}`, await c.exited.then(() => true));
        adoptWorldObjects(ws, [name], [c]);
        childBlockedByPreflight(o);
        const rd = await fixtureReadiness(ws);
        ctx.note(`${at}: child ${childSummary(o)}; readiness ${rd.status} ${rd.r ?? '-'}${rd.d !== null ? ` ${rd.d}` : ''}`);
        expect(o.crashed === at, `the writer did not stop at ${at}`, classOfRefusal(o));
        expect(ok(rd), `${at}: unexpected classification`);
        if (at === 'during-marker') {
          const marker = ws.base.abs(`${name}\\boardroom-work-root.json`);
          const before = sha(fs.readFileSync(marker));
          const again = await transaction(ws);
          const after = sha(fs.readFileSync(marker));
          ctx.note(`resume over a partial marker: ${summary(again)}; marker ${before === after ? 'unchanged' : 'CHANGED'}`);
          expect(again.outcome === 'refused' && before === after, 'a partial marker was resumed over or changed');
        }
        if (at === 'after-marker') {
          const again = await transaction(ws);
          ctx.note(`resume after C5: ${summary(again)}`);
          expect(again.outcome === 'ready' && again.operation === 'resume-c6', 'C6 was not resumed', classOfRefusal(facts(again)));
        }
      }
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W13',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      await readyWorld(ctx, w);
      const r6 = await fixtureReadiness(w);
      expect(r6.status === 'OK' && r6.r === 'R6', 'not OK / R6 before the replacement');
      const mv = base!.renameRegistered('wr', 'wrold', (a, b) => fs.renameSync(a, b));
      if (!mv.ok) throw new Error(mv.reason);
      // An unjournaled replacement at the same path, by the production helper called directly (no journal record).
      const { productionLauncher, runHelperDirect, chainIdentities } = await import('../support/native-env.ts');
      const t = base!.helperTarget('wr');
      if (!t.ok) throw new Error(t.reason);
      const run = await runHelperDirect(productionLauncher(t.target), chainIdentities(base!.path));
      base!.registerHelperResult('wr', 'private', run.result);
      if (run.blocked !== null) throw new Blocked(run.blocked);
      expect(run.result?.outcome === 'created', 'the replacement was not created');
      const rd = await fixtureReadiness(w);
      ctx.note(`after replacement: readiness ${rd.status} ${rd.r ?? '-'} (${rd.finding ?? ''})`);
      expect(rd.status === 'INVALID' && rd.r === 'R5', 'the replaced root was not R5 INVALID');
      expect(fs.existsSync(base!.abs('wrold')) && fs.existsSync(base!.abs('wr')), 'Boardroom removed something');
      return { outcome: 'PASS' };
    },
  },
  // S3-W14 (bad-output fault) has no native case since Assignment 008A (4C-4, P-b): simulation-only (S3-L14; s13, s14).
  // S3-W24 is the last case of stage D (below, after S3-W29): it is the only case that declares a preserved object.
  {
    id: 'S3-W25',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      const c = startOwnChild(childArgs(ctx, base!, { mode: 'wait-at', at: 'after-intent', world: childWorld(w) }));
      const o = childLine(await c.firstLine);
      childBlockedByPreflight(o);
      if (o.waiting !== 'after-intent') ctx.note(`writer: ${childSummary(o)}`);
      expect(o.waiting === 'after-intent', 'the writer did not reach the open transaction', classOfRefusal(o));
      adoptWorldObjects(w, [], [c]);
      const snap = (): string => JSON.stringify(base!.registered().map((x) => x.rel).sort()) + sha(journalBytes(w));
      const before = snap();
      const listing = (): string => JSON.stringify([fs.readdirSync(base!.path), fs.readdirSync(w.location.stateDir)]);
      const lBefore = listing();
      const rd = await fixtureReadiness(w);
      ctx.note(`readiness during the transaction: ${rd.status} (view ${rd.view})`);
      expect(rd.status === 'UNCERTAIN', 'readiness was not UNCERTAIN while a writer was active');
      expect(snap() === before && listing() === lBefore, 'readiness changed the fixture');
      ctx.process('writer ended by the test', await endOwnChild(c));
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W26',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      const w2 = sibling(w, 'wr2');
      const a = startOwnChild(childArgs(ctx, base!, { mode: 'create', world: childWorld(w) }));
      const b = startOwnChild(childArgs(ctx, base!, { mode: 'create', world: childWorld(w2) }));
      const [oa, ob] = [childLine(await a.firstLine), childLine(await b.firstLine)];
      ctx.process('writer wr', await a.exited.then(() => true));
      ctx.process('writer wr2', await b.exited.then(() => true));
      adoptWorldObjects(w, ['wr', 'wr2'], [a, b]);
      ctx.note(`wr: ${childSummary(oa)}`);
      ctx.note(`wr2: ${childSummary(ob)}`);
      for (const o of [oa, ob]) if (String(o.refusal).startsWith('c0-')) childBlockedByPreflight(o);
      // writer-busy is allowed for one of them if the other's transaction outlasted the 5-second bound; then it is retried once.
      const last: [WriterFacts, WriterFacts] = [oa, ob];
      for (const [i, name, ws] of [[0, 'wr', w], [1, 'wr2', w2]] as const) {
        if (last[i].outcome === 'ready') continue;
        const again = await transaction(ws);
        ctx.note(`retry ${name}: ${summary(again)}`);
        last[i] = facts(again);
      }
      const rec = journalText(journalBytes(w));
      const [r1, r2] = [await fixtureReadiness(w), await fixtureReadiness(w2)];
      ctx.note(`journal ${describeJournal(rec)}; wr ${r1.status}, wr2 ${r2.status}, trust ${r1.trust}`);
      // 008F.1: the safety-critical facts first; only "a writer was still refused before starting" is continuable.
      expect(rec.state !== 'torn-tail' && rec.state !== 'malformed-line', 'an interleaved or partial line');
      const refused = last.map(refusedBeforeStarting);
      expect([r1, r2].every((r, i) => refused[i] || (r.status === 'OK' && r.trust === 'TRUSTED')), 'a root that was not refused is not OK on a TRUSTED journal');
      expect(!refused.includes(true), 'a writer was refused twice', classOfRefusal(...[oa, ob].filter((o) => o.outcome !== 'ready'), ...last.filter((_, i) => refused[i])));
      expect(r1.status === 'OK' && r2.status === 'OK' && r1.trust === 'TRUSTED', 'both roots are not OK on a TRUSTED journal');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W28',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      await readyWorld(ctx, w);
      const c = startOwnChild(childArgs(ctx, base!, { mode: 'torn', world: childWorld(sibling(w, 'w28t')) }));
      const o = childLine(await c.firstLine);
      ctx.process('writer that tears its append', await c.exited.then(() => true));
      adoptWorldObjects(sibling(w, 'w28t'), ['w28t'], [c]);
      if (o.crashed !== 'torn-append') ctx.note(`writer: ${childSummary(o)}`);
      expect(o.crashed === 'torn-append', 'the writer did not tear an append', classOfRefusal(o));
      const h0 = sha(journalBytes(w));
      for (let i = 1; i <= 3; i++) {
        const r = await transaction(sibling(w, `w28n${i}`));
        const h = sha(journalBytes(w));
        ctx.note(`attempt ${i}: ${summary(r)}; bytes ${h === h0 ? 'unchanged' : 'CHANGED'}`);
        expect(r.outcome === 'refused' && r.refusal === 'journal-tail-unresolved', 'a write was not refused on the torn tail');
        expect(h === h0, 'the journal bytes changed');
      }
      const last = journalBytes(w);
      expect(last !== null && last[last.length - 1] !== 0x0a, 'a line feed was appended to the torn tail');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W29',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      for (const [name, at, d] of [['w29m', 'after-marker-write', 'D6'], ['w29a', 'after-attempts', 'D11']] as const) {
        const ws = sibling(w, name);
        const c = startOwnChild(childArgs(ctx, base!, { mode: 'crash', at, world: childWorld(ws) }));
        const o = childLine(await c.firstLine);
        ctx.process(`writer stopping at ${at}`, await c.exited.then(() => true));
        adoptWorldObjects(ws, [name], [c]);
        childBlockedByPreflight(o);
        if (o.crashed !== at) ctx.note(`writer: ${childSummary(o)}`);
        expect(o.crashed === at, `the writer did not stop at ${at}`, classOfRefusal(o));
        const rd = await fixtureReadiness(ws);
        const again = await transaction(ws);
        ctx.note(`${at}: readiness ${rd.status} ${rd.r ?? '-'} ${rd.d ?? '-'}; continuation attempt: ${summary(again)}`);
        expect(rd.status === 'INCOMPLETE' && rd.d === d, `${at}: not classified ${d} INCOMPLETE`);
        expect(again.outcome === 'refused', `${at}: the blocked state was continued`);
      }
      return { outcome: 'PASS' };
    },
  },
  // ---- always last (008A, 4C-4 P-b): every other stage D row completes before the one declared preservation.
  {
    id: 'S3-W24',
    stage: 'D',
    needsBase: true,
    // The only declared preservation of stage D (4C-4, P-b): w24b, made by the orphaned helper after its writer was
    // ended; its creation cannot be proven by design. Its base and the run container are then retained with it (exit 6).
    // 008F (F-008F-4): on Windows Node keeps its children in a kill-on-close job, so ending the writer normally ends its
    // helper too; then no folder appears, nothing is preserved and stage D ends with exit 0 instead.
    mayPreserve: ['w24b'],
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const w = await prepareWorld(base!);
      // A-025-08: every claim is an assertion credited only when observed (support/w24-evidence.ts).
      for (const [name, at] of [['w24a', 'after-helper-record'], ['w24b', 'after-go']] as const) {
        const ws = sibling(w, name);
        const recordsBefore = journalHelperRecords(ws).length;
        const c = startOwnChild(childArgs(ctx, base!, { mode: 'wait-at', at, world: childWorld(ws), helper: { variant: 'test', descriptor: 'private', fault: 'pause-after-pin' } }));
        const o = childLine(await c.firstLine);
        childBlockedByPreflight(o);
        if (o.waiting !== at) ctx.note(`${at}: writer: ${childSummary(o)}`);
        const helpers = journalHelperRecords(ws).slice(recordsBefore);
        const childEnded = await endOwnChild(c);
        ctx.process(`writer ended by the test at ${at}`, childEnded);
        adoptWorldObjects(ws, [name], [c]);
        const helper = helpers.length === 1 ? helpers[0]! : null;
        const result = await runW24Scenario(
          { at, childWaitingAt: typeof o.waiting === 'string' ? o.waiting : null, childEndObserved: childEnded, newHelperRecords: helpers.length },
          {
            queryHelper: async () => (helper === null ? { state: 'unknown', how: 'no single helper record' } : queryRecordedHelper(helper)),
            freshTransaction: async () => {
              const r = await transaction(ws);
              blockedByPreflight(r);
              return { outcome: r.outcome, refusal: r.refusal, r: r.classification?.r ?? null, operation: r.operation, createdRecord: r.appended.some((a) => a.kind === 'workroot-created') };
            },
            targetOnDisk: async () => {
              try {
                fs.lstatSync(ws.workRoot);
                return 'present';
              } catch (e) {
                return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'unknown';
              }
            },
            pause: (ms) => sleep(ms),
            now: () => Date.now(),
          },
        );
        for (const st of result.steps) ctx.note(`${at}: ${st}`);
        for (const a of result.assertions) ctx.assertion(`${at} ${a.id}`, a.status, a.evidence);
        // 008A (A-037-02): each claim credited only from what this run observed, never from the verdict below.
        for (const cl of creditW24Claims(result).map((x) => claimAssertion(at, x))) ctx.assertion(cl.id, cl.status, cl.evidence);
        if (result.verdict === 'UNRESOLVED') {
          // No cleanup (the ledger keeps it unresolved whatever a later query says), no further native case, a non-passing exit.
          currentLedger().markUnresolved(`helper of the ${at} scenario`, 'the case could not establish its end (A-025-08 branch C)');
          ctx.note(`${at}: helper outcome UNRESOLVED: the fixture is preserved untouched and the stage stops`);
          return { outcome: 'BLOCKED' };
        }
        if (result.verdict === 'HARNESS_ERROR') throw new HarnessError(`${at}: ${result.failures.join('; ')}`);
        if (result.verdict === 'FAIL') throw new Error(`${at}: ${result.failures.join('; ')}`);
      }
      return { outcome: 'PASS' };
    },
  },
];
