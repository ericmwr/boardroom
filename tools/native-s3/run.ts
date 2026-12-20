/**
 * The S3 native verification command (Assignment 005B.3E, S3.4):
 *
 *   npm run native:s3 -- --list
 *   npm run native:s3 -- --stage A
 *   npm run native:s3 -- --stage B --confirm-read-only
 *   npm run native:s3 -- --stage C --confirm-native-run=<fingerprint>
 *   npm run native:s3 -- --stage D --confirm-native-run=<fingerprint> --e2ii-approved=<fingerprint>
 *   npm run native:s3 -- --stage E
 *
 * This is the only entry point of test/native-s3/. It is not part of
 * `npm test`, `npm run test:all` or any other script, has no install hook,
 * and its case files are not named *.test.ts, so test discovery never runs
 * them (and they run nothing on import). Every stage passes the gate first
 * (test/native-s3/support/gate.ts). Prepared in 005B.3E; running stages B
 * to E needs the native-run authorization, stage D also E-2 (ii).
 *
 * Exit codes: 0 all passed; 1 a failure or harness error; 2 refused by the
 * gate (nothing run); 3 something left behind that no case declared, or a
 * process not observed to end; 4 blocked (a precondition or an
 * operating-system refusal); 5 refused to start because earlier fixtures
 * are still present; 6 passed, with helper output a case declared it may
 * preserve (no creation evidence, A-025-02) left for manual removal.
 *
 * 005B.3E.1: every case runs with its own process ledger (A-025-06); the
 * ledger is settled before any cleanup, also after a thrown body, and an
 * unresolved process preserves the fixture and stops the stage. The
 * null-DACL variant is never created (A-025-03). Stage D needs the latest
 * stage C evidence to be a complete pass for this code and these binaries
 * (A-025-05).
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGitRevision, sourceFingerprint } from '../diagnostics/source-info.ts';
import { INVENTORY, inventoryCounts } from '../../test/native-s3/inventory.ts';
import { binaryFacts, STAGE_A_CASES } from '../../test/native-s3/cases/stage-a.ts';
import { STAGE_B_CASES } from '../../test/native-s3/cases/stage-b.ts';
import { STAGE_C_CASES } from '../../test/native-s3/cases/stage-c.ts';
import { STAGE_D_HELPER_CASES } from '../../test/native-s3/cases/stage-d-helper.ts';
import { STAGE_D_ROUTINE_CASES } from '../../test/native-s3/cases/stage-d-routine.ts';
import { leftoverBases, OUTPUT_ROOT, STAGE_E_CASES } from '../../test/native-s3/cases/stage-e.ts';
import { createFixtureBase, type FixtureBase, type VerifiedTemp, verifyTemp } from '../../test/native-s3/support/boundary.ts';
import { Blocked, type CaseContext, HarnessError, type NativeCase } from '../../test/native-s3/support/case.ts';
import { runWithBase } from '../../test/native-s3/support/cleanup.ts';
import { ProcessLedger, setProcessLedger } from '../../test/native-s3/support/processes.ts';
import { latestStageCEvidence, type StageCEvidence } from '../../test/native-s3/support/stage-c-evidence.ts';
import { type CaseOutcome, type CaseRecord, type LeftItem, emptyAccounting, exitCodeOf, FileLedger, NATIVE_SUITE_ASSIGNMENT, NATIVE_SUITE_SCHEMA, NATIVE_SUITE_TOOL, NATIVE_SUITE_VERSION, type NativeReport, renderMarkdown, runFolderName, sanitizationFindings, sanitizeContext, sanitizeValue, totalsOf } from '../../test/native-s3/support/evidence.ts';
import { evaluateGate, type NativeAuthorization, type RunOptions, type Stage } from '../../test/native-s3/support/gate.ts';
import { powershellVersion, REPO_ROOT, windowsBoundaryPorts, windowsRemovePorts } from '../../test/native-s3/support/native-env.ts';

export const STAGE_CASES: Readonly<Record<Stage, readonly NativeCase[]>> = {
  A: STAGE_A_CASES,
  B: STAGE_B_CASES,
  C: STAGE_C_CASES,
  D: [...STAGE_D_HELPER_CASES, ...STAGE_D_ROUTINE_CASES],
  E: STAGE_E_CASES,
};

/** A-025-05: is the latest stage C run a complete pass for this fingerprint and the current binaries (prerequisite of stage D)? */
export function stageCPassed(fingerprint: string, root: string = OUTPUT_ROOT): StageCEvidence {
  return latestStageCEvidence({ root, fingerprint, binaries: binaryFacts(), required: STAGE_C_CASES.map((c) => c.id), io: { readdir: (p) => fs.readdirSync(p), readFile: (p) => fs.readFileSync(p, 'utf8') } });
}

/** Bounds of the process settlement before cleanup (A-025-06). */
export const SETTLE_WAIT_MS = 10_000;
export const SETTLE_TERMINATE_WAIT_MS = 10_000;

/**
 * Marks left objects a case declared it may preserve (A-025-02). Only a
 * declared direct child left because it is not proven created, and the
 * ancestors left only because they contain such objects, are declared;
 * anything left for another reason (boundary, identity, removal failure,
 * skipped cleanup) is not.
 */
export function markDeclared(left: readonly LeftItem[], mayPreserve: readonly string[]): LeftItem[] {
  const contains = (l: LeftItem) => /^contains (an object|objects) that (was|were) left in place/.test(l.reason);
  const primary = left.filter((l) => !contains(l));
  const isDeclared = (l: LeftItem) => mayPreserve.includes(l.rel) && l.reason.startsWith('not removed: not proven created by this run');
  const allPrimaryDeclared = primary.length > 0 && primary.every(isDeclared);
  return left.map((l) => ({ ...l, declared: isDeclared(l) || (contains(l) && allPrimaryDeclared) }));
}

/**
 * Why the remaining cases must not run after this one (null: continue).
 * A-025-06: an unresolved process, a cleanup that was not started or that
 * threw, an unsafe boundary or any undeclared leftover always stops the
 * stage; --keep-going only continues past FAIL, BLOCKED and harness errors.
 */
export function stopReason(rec: CaseRecord, keepGoing: boolean): string | null {
  if (rec.settlement.some((p) => p.outcome === 'unresolved')) return `${rec.id}: a process was not observed to end; its fixture was preserved and no further native case was run (--keep-going does not apply)`;
  if (rec.cleanupSkipped !== null) return `${rec.id}: cleanup was not started (${rec.cleanupSkipped}); no further native case was run`;
  if (rec.cleanupError !== null && /^cleanup could not run/.test(rec.cleanupError)) return `${rec.id}: the cleanup failed with an exception; no further native case was run (--keep-going does not apply)`;
  if (rec.fixtures.left.some((l) => l.declared !== true)) return `${rec.id}: a fixture was left in place; the remaining cases were not run (stage E lists it; --keep-going does not apply)`;
  if (rec.outcome === 'BLOCKED' && rec.detail.some((d) => d.includes('N10'))) return 'an executable was blocked by the operating system; the remaining cases were not run';
  if (!keepGoing && (rec.outcome === 'FAIL' || rec.outcome === 'HARNESS_ERROR' || rec.outcome === 'BLOCKED')) return `${rec.id} did not pass; the remaining cases were not run (use --keep-going to continue past failures)`;
  return null;
}

export function listInventory(): string {
  const c = inventoryCounts();
  const lines = INVENTORY.map((r) => `${r.id}  stage ${r.stage}  ${r.cls.padEnd(9)}  ${r.requirement.padEnd(15)}  ${r.title}`);
  const excluded = INVENTORY.flatMap((r) => (r.excludedAssertions ?? []).map((x) => `${r.id}: ${x}`));
  return `${lines.join('\n')}\n\n${c.total} rows: ${c.required} required, ${c.optional} optional, ${c.simulationOnly} simulation only, ${c.notTestable} not testable within the fixture boundary\nRequired rows: ${c.requiredFullyNative} fully native, ${c.requiredPartlyNative} partly native; ${c.excludedAssertions} assertion excluded from native execution (A-025-03): ${excluded.join('; ')}\n`;
}

async function runStage(auth: NativeAuthorization, options: RunOptions, log: (s: string) => void): Promise<number> {
  const keepGoing = options.keepGoing;
  const stage = auth.stage;
  const started = new Date();
  fs.mkdirSync(OUTPUT_ROOT, { recursive: true }); // the output folder only; never a fixture
  const runDir = path.join(OUTPUT_ROOT, runFolderName(stage, started));
  fs.mkdirSync(runDir);
  const token = randomBytes(24).toString('hex');
  fs.writeFileSync(path.join(runDir, 'gate.json'), `${JSON.stringify({ stage, fingerprint: auth.fingerprint, token, at: started.toISOString() })}\n`, { flag: 'wx' });
  const ledger = new FileLedger(path.join(runDir, 'ledger.jsonl'));
  const before = process.platform === 'win32' ? leftoverBases() : [];
  const cases: CaseRecord[] = [];
  const accounting = emptyAccounting();
  const notice: string[] = [
    'Prepared in Assignment 005B.3E (S3.4). Native evidence only for cases marked "native"; nothing here is simulated.',
    'Stages C and D create fixtures only under %TEMP%\\br-s3-<random> and remove only what this run registered, non-recursively.',
    'local-detail.json and ledger.jsonl stay on this PC unless the Architect asks for them; report.md and report.json are the shareable files.',
  ];
  notice.push('The null-DACL test variant is excluded from native execution (A-025-03): never created; its assertion is simulation-only and reported as excluded.');
  let temp: VerifiedTemp | null = null;
  let stop: string | null = null;
  if ((stage === 'C' || stage === 'D') && before.length > 0) stop = `earlier fixture folders are still present (${before.length}); run stage E and follow its manual steps first`;
  if (stop === null && (stage === 'C' || stage === 'D')) {
    const v = await verifyTemp(windowsBoundaryPorts());
    if (!v.ok) stop = `the temporary folder failed verification: ${v.reason}`;
    else {
      temp = v.temp;
      notice.push(`%TEMP% privacy: ${temp.privacy}${temp.privacy !== 'private' ? ' (weakened descriptors will be refused)' : ''}`);
    }
  }
  const removePorts = process.platform === 'win32' ? windowsRemovePorts() : null;
  for (const c of STAGE_CASES[stage]) {
    const row = INVENTORY.find((r) => r.id === c.id)!;
    const rec: CaseRecord = { id: c.id, title: row.title, evidence: 'native', expected: row.expected, outcome: 'SKIP', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], durationMs: 0 };
    cases.push(rec);
    if (stop !== null) {
      rec.evidence = 'not-run';
      rec.detail.push(`not run: ${stop}`);
      continue;
    }
    const t0 = Date.now();
    log(`--- ${c.id} ${row.title}\n`);
    const ctx: CaseContext = { auth, runDir, token, note: (l) => rec.detail.push(l), process: (role, ended) => rec.processes.push({ role, ended }), excluded: (a) => rec.excluded.push(a) };
    // A-025-06: a fresh process ledger for this case; every process it starts is registered at its start.
    const plg = new ProcessLedger();
    setProcessLedger(plg);
    const settle = async (): Promise<string | null> => {
      const st = await plg.settle({ waitMs: SETTLE_WAIT_MS, terminateWaitMs: SETTLE_TERMINATE_WAIT_MS });
      rec.settlement = st.processes;
      return st.unresolved.length === 0 ? null : `unresolved process: ${st.unresolved.map((u) => `${u.role} (${u.how})`).join('; ')}`;
    };
    const runBody = async (b: FixtureBase | null): Promise<CaseOutcome> => {
      try {
        return (await c.body(ctx, b)).outcome;
      } catch (e) {
        if (e instanceof Blocked) {
          rec.detail.push(`blocked: ${e.message}`);
          return 'BLOCKED';
        }
        if (e instanceof HarnessError) {
          rec.bodyError = `harness: ${e.message}`;
          return 'HARNESS_ERROR';
        }
        throw e;
      }
    };
    if (!c.needsBase) {
      try {
        rec.outcome = await runBody(null);
      } catch (e) {
        rec.outcome = 'FAIL';
        rec.bodyError = e instanceof Error ? e.message : String(e);
      }
      try {
        rec.cleanupSkipped = await settle();
      } catch (e) {
        rec.cleanupSkipped = `process settlement failed: ${e instanceof Error ? e.message : String(e)}`;
      }
    } else {
      const created = await createFixtureBase(windowsBoundaryPorts(), temp!, ledger);
      const base = created.ok ? created.base : created.created;
      if (!created.ok) rec.detail.push(`fixture base refused: ${created.reason}`);
      if (base === null) {
        rec.outcome = 'HARNESS_ERROR';
      } else {
        accounting.basesCreated++;
        rec.fixtures.basesCreated++;
        const out = await runWithBase(base, removePorts!, async (b) => (created.ok ? runBody(b) : ('HARNESS_ERROR' as CaseOutcome)), { beforeCleanup: settle });
        rec.outcome = out.bodyError !== null ? 'FAIL' : (out.value ?? 'HARNESS_ERROR');
        if (out.bodyError !== null) rec.bodyError = out.bodyError;
        rec.cleanupError = out.cleanupError;
        rec.cleanupSkipped = out.cleanupSkipped;
        const cl = out.cleanup;
        const preserved = markDeclared(out.preserved.map((l) => ({ base: base.name, rel: l.rel, reason: l.reason, ...(l.descriptor !== undefined ? { descriptor: l.descriptor } : {}), ...(l.provenance !== undefined ? { provenance: l.provenance } : {}) })), []);
        for (const item of preserved) {
          rec.fixtures.left.push(item);
          accounting.left.push(item);
        }
        const registered = base.registered().length;
        rec.fixtures.objectsCreated += registered;
        accounting.objectsCreated += registered;
        if (cl !== null) {
          rec.fixtures.removed += cl.removed.length + (cl.complete ? 1 : 0);
          accounting.removed += cl.removed.length + (cl.complete ? 1 : 0);
          rec.fixtures.vanished += cl.vanished.length;
          accounting.vanished += cl.vanished.length;
          const items = markDeclared(cl.left.map((l) => ({ base: base.name, rel: l.rel, reason: l.reason, ...(l.descriptor !== undefined ? { descriptor: l.descriptor } : {}), ...(l.provenance !== undefined ? { provenance: l.provenance } : {}) })), c.mayPreserve ?? []);
          for (const item of items) {
            rec.fixtures.left.push(item);
            accounting.left.push(item);
          }
          ledger.append({ event: 'cleanup', base: base.name, removed: cl.removed.length, left: cl.left.length });
        }
      }
    }
    rec.durationMs = Date.now() - t0;
    log(`    ${rec.outcome}${rec.bodyError !== null ? `: ${rec.bodyError}` : ''}${rec.cleanupError !== null ? ` [cleanup: ${rec.cleanupError}]` : ''}\n`);
    stop = stopReason(rec, keepGoing);
  }
  const after = process.platform === 'win32' ? leftoverBases() : [];
  const unresolved = cases.flatMap((c) => [...c.settlement.filter((p) => p.outcome === 'unresolved').map((p) => `${c.id}: ${p.role}`), ...c.processes.filter((p) => !p.ended).map((p) => `${c.id}: ${p.role} (not observed to end by the case)`)]);
  const git = readGitRevision(REPO_ROOT);
  const report: NativeReport = {
    schemaVersion: NATIVE_SUITE_SCHEMA,
    tool: NATIVE_SUITE_TOOL,
    toolVersion: NATIVE_SUITE_VERSION,
    assignment: NATIVE_SUITE_ASSIGNMENT,
    stage,
    tier: auth.tier,
    startedAt: started.toISOString(),
    endedAt: new Date().toISOString(),
    source: { gitRevision: git.revision === null ? null : git.revision.slice(0, 12), sourceFingerprint: auth.fingerprint },
    environment: { platform: process.platform, node: process.versions.node, powershell: process.platform === 'win32' ? await powershellVersion() : null, osRelease: os.release() },
    binaries: binaryFacts(),
    cases,
    totals: totalsOf(cases),
    fixtures: accounting,
    leftovers: { before, after },
    unresolvedProcesses: unresolved,
    stop,
    excludedAssertions: cases.flatMap((c) => c.excluded.map((x) => `${c.id}: ${x}`)),
    exitCode: 0,
    sanitization: { status: 'PASS', findings: [] },
    notice,
  };
  report.exitCode = stop !== null && stop.startsWith('earlier fixture') ? 5 : exitCodeOf(report);
  fs.writeFileSync(path.join(runDir, 'local-detail.json'), `${JSON.stringify(report, null, 2)}\n`);
  const sctx = sanitizeContext(process.env, REPO_ROOT, process.platform === 'win32');
  const shareable = sanitizeValue(report, sctx);
  const json = `${JSON.stringify(shareable, null, 2)}\n`;
  const md = renderMarkdown(shareable);
  const findings = sanitizationFindings([json, md], sctx);
  if (findings.length > 0) {
    report.sanitization = { status: 'FAIL', findings };
    report.exitCode = 1;
    log(`Sanitization check FAILED (${findings.join(', ')}): the shareable report was not written. local-detail.json is in ${runDir}\n`);
  } else {
    fs.writeFileSync(path.join(runDir, 'report.json'), json);
    fs.writeFileSync(path.join(runDir, 'report.md'), md);
  }
  ledger.append({ event: 'run-complete' });
  log(`\nStage ${stage}: ${Object.entries(report.totals).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ') || 'no cases'}; fixtures left ${accounting.left.length}; exit ${report.exitCode}\n`);
  log(`Reports: ${path.relative(REPO_ROOT, runDir)}\n`);
  return report.exitCode;
}

export async function main(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const fp = sourceFingerprint(REPO_ROOT).fingerprint;
  const g = evaluateGate({ platform: process.platform, argv, env: process.env, fingerprint: fp, stageCPassed: (f) => stageCPassed(f) });
  if (!g.ok) {
    log(`Refused: ${g.reason}\nNothing was run.\n`);
    return 2;
  }
  if (g.list) {
    log(listInventory());
    return 0;
  }
  log(`Boardroom S3 native suite, stage ${g.auth.stage}; source fingerprint ${fp}\n`);
  return runStage(g.auth, g.options, log);
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));
