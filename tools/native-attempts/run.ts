/**
 * The attempt verification suite (Assignment 010D):
 *
 *   npm run native:attempts -- --list
 *   npm run native:attempts -- --preview
 *   npm run native:attempts -- --run --confirm=<fingerprint>:<helper>
 *
 * One session, one command. Not part of any test script; the gate
 * (test/native-attempts/support/gate.ts) refuses every other start.
 *
 * Fixtures: one private run folder `%LOCALAPPDATA%\br-s3-<random>` made by the
 * pinned S3 fixture helper, one private case folder per case inside it, and in
 * each a work root made by the production creation transaction with its own
 * fixture profile, journal and writer-lock name. Creation, registration,
 * process settlement, cleanup and reconciliation are the accepted S3 code. The
 * suite's name prefix is the S3 one because the pinned helper accepts no other.
 *
 * A failed independent claim never ends the session: the case is reported as
 * failed and the next one starts, after its processes have ended, its fixtures
 * are removed and the run folder is confirmed intact and empty. Everything
 * else (a safety claim, an unexpected exception, a process not proven ended,
 * anything left over) stops the session at once and keeps what is there.
 *
 * Exit codes as in the S3 suite: 0 pass; 1 a claim failed or the harness could
 * not work; 2 refused, nothing run; 3 something left or a process not proven
 * ended; 4 blocked by the system; 5 earlier fixtures are present.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestVariantHelperLauncher } from '../../src/workroot/helper-native.ts';
import { BODIES, type CaseBody } from '../../test/native-attempts/cases.ts';
import { AREAS, CASES, type CaseDef } from '../../test/native-attempts/inventory.ts';
import { AttemptBase } from '../../test/native-attempts/support/base.ts';
import { Claims } from '../../test/native-attempts/support/claims.ts';
import { confirmation, evaluateGate, OUTPUT_ROOT, runCommand } from '../../test/native-attempts/support/gate.ts';
import { openNative } from '../../test/native-attempts/support/native-platform.ts';
import type { EvidenceKind, OpenPlatform } from '../../test/native-attempts/support/platform.ts';
import { ASSIGNMENT, ATTEMPT_TEXT, renderMarkdown, type ReportText, type SuiteReport, TOOL, TOOL_VERSION } from '../../test/native-attempts/support/report.ts';
import type { TimingReport } from '../../test/native-attempts/support/timing.ts';
import { binaryFacts } from '../../test/native-s3/cases/stage-a.ts';
import { describeBlocking, localFixtureInventory } from '../../test/native-s3/cases/stage-e.ts';
import type { FixtureBase, Identity } from '../../test/native-s3/support/boundary.ts';
import { Blocked, Expectation, HarnessError } from '../../test/native-s3/support/case.ts';
import { type RemovePorts, runWithBase } from '../../test/native-s3/support/cleanup.ts';
import { type ContainerAccount, decideCompletion, type InventoryResult, reconcileInventory } from '../../test/native-s3/support/completion.ts';
import { type ContainerPorts, createCaseBase, createRunContainer, type InventoryPorts, listOwnContainer, type RunContainer, verifyLocalParent } from '../../test/native-s3/support/container.ts';
import { type CaseRecord, emptyAccounting, FileLedger, type LeftItem, sanitizationFindings, sanitizeContext, sanitizeValue } from '../../test/native-s3/support/evidence.ts';
import { powershellVersion, REPO_ROOT, runHelperDirect, windowsContainerPorts, windowsInventoryPorts, windowsRemovePorts } from '../../test/native-s3/support/native-env.ts';
import { ProcessLedger, setProcessLedger } from '../../test/native-s3/support/processes.ts';
import { readGitRevision, sourceFingerprint } from '../diagnostics/source-info.ts';
import { continuationProblem, finishContainer, NEVER_SETTLED, settleLedger, stopReason } from '../native-s3/run.ts';

/** Everything system-specific the session needs. The cloud rehearsal supplies simulated parts. */
export interface SuiteParts {
  kind: EvidenceKind;
  container: ContainerPorts;
  inventory: InventoryPorts;
  remove: RemovePorts;
  open: OpenPlatform;
  outputRoot: string;
  powershell: () => Promise<string | null>;
}

export function windowsParts(): SuiteParts {
  return {
    kind: 'native',
    container: {
      ...windowsContainerPorts(),
      // The private descriptor and no fault, always: this suite has no other fixture descriptor.
      createPrivate: async (target, chain) => {
        const l = createTestVariantHelperLauncher(target, { descriptor: 'private', fault: 'none' }, process.env);
        if (!l.ok) throw new Error(`the fixture helper is not usable: ${l.reason}`);
        const { started, blocked, pid, ready, result, violation, exitCode, completion } = await runHelperDirect(l.launcher, [...chain]);
        return { started, blocked, pid, ready, result, violation, exitCode, completion };
      },
    },
    inventory: windowsInventoryPorts(),
    remove: windowsRemovePorts(),
    open: openNative,
    outputRoot: path.join(REPO_ROOT, OUTPUT_ROOT),
    powershell: powershellVersion,
  };
}

/** What a session runs. Session, fixtures, cleanup and report are the same for every suite (016C). */
export interface SuiteDef {
  tool: string;
  toolVersion: string;
  assignment: string;
  text: ReportText;
  cases: readonly CaseDef[];
  bodies: Readonly<Record<string, CaseBody>>;
}
export const ATTEMPT_SUITE: SuiteDef = { tool: TOOL, toolVersion: TOOL_VERSION, assignment: ASSIGNMENT, text: ATTEMPT_TEXT, cases: CASES, bodies: BODIES };

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const inventoryText = (i: InventoryResult): string => (i.status === 'collected' ? `${i.names.length} blocking` : i.status === 'unavailable' ? `unavailable: ${i.reason}` : 'not collected');

export interface SuiteOptions {
  fingerprint: string;
  log: (s: string) => void;
  /** Rehearsal only: a part of the cases. */
  only?: readonly string[];
}

export async function runSuite(parts: SuiteParts, o: SuiteOptions, suite: SuiteDef = ATTEMPT_SUITE): Promise<SuiteReport> {
  const started = new Date();
  fs.mkdirSync(parts.outputRoot, { recursive: true });
  const runDir = path.join(parts.outputRoot, started.toISOString().replace(/[-:]/g, '').replace('.', '-'));
  fs.mkdirSync(runDir);
  const token = randomBytes(24).toString('hex');
  fs.writeFileSync(path.join(runDir, 'gate.json'), `${JSON.stringify({ suite: suite.tool, fingerprint: o.fingerprint, token, at: started.toISOString() })}\n`, { flag: 'wx' });
  const ledger = new FileLedger(path.join(runDir, 'ledger.jsonl'));

  const before = await localFixtureInventory(parts.inventory);
  const cases: CaseRecord[] = [];
  const accounting = emptyAccounting();
  const runLeft: LeftItem[] = [];
  const caseSettlement = new Map<string, string | null>();
  let timing: TimingReport | null = null;
  let container: RunContainer | null = null;
  let account: ContainerAccount | null = null;
  let priorLocal: Identity[] | null = null;
  let runSettled: string | null = null;
  let stop: string | null = null;
  let runProblem: { kind: 'blocked' | 'harness'; detail: string } | null = null;
  let preStop: { kind: 'earlier-fixtures' | 'inventory-unavailable'; detail: string } | null = null;
  const halt = (kind: 'blocked' | 'harness', detail: string): void => {
    stop ??= detail;
    runProblem ??= { kind, detail };
  };

  if (before.status !== 'collected') preStop = { kind: 'inventory-unavailable', detail: `the fixture inventory could not be collected (${inventoryText(before)}); nothing was run` };
  else if (before.names.length > 0) preStop = { kind: 'earlier-fixtures', detail: `earlier fixture folders are present (${before.names.length}: ${describeBlocking(before)}); nothing was run; remove nothing before the Architect has reviewed it` };
  if (preStop !== null) stop = preStop.detail;
  else {
    const v = await verifyLocalParent(parts.container);
    if (!v.ok) halt('blocked', `the Local application data folder failed verification: ${v.reason}`);
    else {
      const local = v.v.local;
      priorLocal = [...local.chain.map((c) => c.identity), local.identity];
      const plg = new ProcessLedger();
      setProcessLedger(plg);
      runSettled = NEVER_SETTLED;
      try {
        const cr = await createRunContainer(parts.container, local, ledger);
        container = cr.ok ? cr.container : cr.created;
        if (!cr.ok) {
          halt(cr.harness ? 'harness' : 'blocked', `the run folder was not prepared: ${cr.reason}`);
          if (cr.unproven !== null) {
            const u = cr.unproven;
            runLeft.push({ base: u.name, container: u.name, rel: '', reason: `not removed: ${u.reason}`, provenance: u.provenance, path: u.path, declared: false });
            account = { name: u.name, status: 'left', reason: u.reason };
          }
        }
      } catch (e) {
        halt('harness', `the run folder creation failed: ${message(e)}`);
      }
      runSettled = (await settleLedger(plg)).state;
      if (runSettled !== null) halt('harness', `a helper process was not proven ended (${runSettled})`);
    }
  }

  for (const def of suite.cases.filter((c) => o.only === undefined || o.only.includes(c.id))) {
    const rec: CaseRecord = { id: def.id, title: def.title, evidence: parts.kind, expected: `${def.claims.length} claims`, outcome: 'SKIP', detail: [], bodyError: null, cleanupError: null, fixtures: emptyAccounting(), processes: [], settlement: [], cleanupSkipped: null, excluded: [], assertions: [], durationMs: 0 };
    cases.push(rec);
    if (stop !== null) {
      rec.evidence = 'not-run';
      rec.detail.push(`not run: ${stop}`);
      continue;
    }
    const t0 = Date.now();
    o.log(`${def.id} ${def.title}\n`);
    timing = (await runCase(def, rec)) ?? timing;
    rec.durationMs = Date.now() - t0;
    o.log(`   ${rec.outcome} (${Math.round(rec.durationMs / 1000)} s)${rec.bodyError !== null ? `: ${rec.bodyError}` : ''}\n`);
    stop = stopReason(rec, true);
    if (stop === null && rec.outcome === 'FAIL') {
      stop = continuationProblem(rec, await listing(container!));
      if (stop === null) rec.detail.push('the session went on: only independent claims failed, processes ended, fixtures removed, run folder empty');
    }
  }

  async function listing(c: RunContainer, cleanup: Parameters<typeof listOwnContainer>[2] = null): Promise<Awaited<ReturnType<typeof listOwnContainer>>> {
    return listOwnContainer(c, { lstat: parts.container.lstat, attributes: parts.container.attributes, readdir: parts.inventory.readdir }, cleanup);
  }

  async function runCase(def: CaseDef, rec: CaseRecord): Promise<TimingReport | null> {
    const plg = new ProcessLedger();
    setProcessLedger(plg);
    caseSettlement.set(def.id, NEVER_SETTLED);
    const settle = async (): Promise<string | null> => {
      const s = await settleLedger(plg);
      rec.settlement = s.processes;
      caseSettlement.set(def.id, s.state);
      return s.state;
    };
    const leave = (item: LeftItem): void => {
      rec.fixtures.left.push(item);
      accounting.left.push(item);
    };
    const close = (name: string, status: 'removed' | 'left' | 'unaccounted'): void => {
      rec.fixtures.bases.push({ name, caseId: def.id, status });
      accounting.bases.push({ name, caseId: def.id, status });
    };
    let made: Awaited<ReturnType<typeof createCaseBase>>;
    try {
      made = await createCaseBase(parts.container, container!, ledger);
    } catch (e) {
      made = { ok: false, reason: `case folder creation failed: ${message(e)}`, created: null, unproven: null, harness: true };
    }
    const plain = made.ok ? made.base : made.created;
    if (!made.ok) rec.detail.push(`case folder not prepared: ${made.reason}`);
    if (plain === null) {
      rec.outcome = !made.ok && !made.harness ? 'BLOCKED' : 'HARNESS_ERROR';
      rec.cleanupSkipped = await settle();
      if (!made.ok && made.unproven !== null) {
        leave({ base: made.unproven.name, container: container!.name, rel: '', reason: `not removed: ${made.unproven.reason}`, caseId: def.id, path: made.unproven.path, provenance: made.unproven.provenance, declared: false });
        close(made.unproven.name, 'left');
      }
      return null;
    }
    const base = new AttemptBase(plain, ledger);
    accounting.basesCreated++;
    rec.fixtures.basesCreated++;
    const claims = new Claims(def.claims, (l) => rec.detail.push(l));
    const body = async (_b: FixtureBase): Promise<{ outcome: CaseRecord['outcome']; timing: TimingReport | null }> => {
      if (!made.ok) return { outcome: 'HARNESS_ERROR', timing: null };
      try {
        const t = await suite.bodies[def.id]!({ base, claims, open: parts.open, runDir, token, id: def.id });
        claims.settle();
        return { outcome: 'PASS', timing: t };
      } catch (e) {
        if (e instanceof Blocked || e instanceof HarnessError) {
          rec.bodyError = message(e);
          return { outcome: e instanceof Blocked ? 'BLOCKED' : 'HARNESS_ERROR', timing: null };
        }
        rec.failureKind = e instanceof Expectation ? e.failureClass : 'exception';
        if (rec.failureKind === 'exception') rec.detail.push(`where: ${where(e)}`, claims.explain());
        throw e;
      }
    };
    const out = await runWithBase(base, parts.remove, body, { beforeCleanup: settle });
    rec.outcome = out.bodyError !== null ? 'FAIL' : out.value!.outcome;
    rec.bodyError = out.bodyError ?? rec.bodyError;
    rec.cleanupError = out.cleanupError;
    rec.cleanupSkipped = out.cleanupSkipped;
    rec.assertions = claims.records();
    const cl = out.cleanup;
    const made2 = base.madeCount();
    rec.fixtures.objectsCreated = made2.made;
    accounting.objectsCreated += made2.made;
    const removed = made2.released + (cl === null ? 0 : cl.removed.length);
    rec.fixtures.removed = removed;
    accounting.removed += removed;
    rec.fixtures.vanished = cl?.vanished.length ?? 0;
    accounting.vanished += rec.fixtures.vanished;
    if (rec.fixtures.vanished > 0) rec.detail.push(`vanished: ${cl!.vanished.join(', ')}`);
    for (const l of [...out.preserved, ...(cl?.left ?? [])]) leave({ base: base.name, container: container!.name, rel: l.rel, reason: l.reason, caseId: def.id, path: l.rel === '' ? base.path : base.abs(l.rel), ...(l.provenance !== undefined ? { provenance: l.provenance } : {}), declared: false });
    ledger.append({ event: 'cleanup', base: base.name, removed, left: rec.fixtures.left.length });
    close(base.name, cl?.complete === true ? 'removed' : rec.fixtures.left.length > 0 ? 'left' : 'unaccounted');
    return out.value?.timing ?? null;
  }

  let children: InventoryResult = { status: 'not-applicable' };
  if (container !== null) {
    const c: RunContainer = container;
    const cc = await finishContainer(c, { lstat: parts.container.lstat, attributes: parts.container.attributes, rmdir: parts.remove.rmdir }, { runSettlement: runSettled, caseSettlement, reported: [], bases: accounting.bases, left: accounting.left }, ledger);
    account = { name: c.name, status: cc.removed ? 'removed' : 'left', reason: cc.reason };
    if (!cc.removed) runLeft.push({ base: c.name, container: c.name, rel: '', reason: cc.reason ?? 'not removed', provenance: c.provenance, path: c.path, declared: false });
    children = await listing(c, cc);
  }
  const after = await localFixtureInventory(parts.inventory, priorLocal);
  const reconciliation = reconcileInventory({ createsFixtures: true, before, after, bases: accounting.bases, left: [...accounting.left, ...runLeft], vanished: accounting.vanished, container: account, containerChildren: children });
  const unresolved = cases.flatMap((c) => c.settlement.filter((p) => p.outcome === 'unresolved').map((p) => `${c.id}: ${p.role}`));
  const decision = decideCompletion({ cases, preStop, reconciliation, unresolvedProcesses: unresolved, runLeft, runProblem });
  const bin = binaryFacts();
  const report: SuiteReport = {
    schema: 1,
    tool: suite.tool,
    toolVersion: suite.toolVersion,
    assignment: suite.assignment,
    evidence: parts.kind,
    startedAt: started.toISOString(),
    endedAt: new Date().toISOString(),
    source: { revision: readGitRevision(REPO_ROOT).revision?.slice(0, 12) ?? null, fingerprint: o.fingerprint },
    environment: { platform: process.platform, osRelease: os.release(), node: process.versions.node, powershell: await parts.powershell() },
    binaries: { productionHelper: bin.productionHelper, testVariantHelper: bin.testVariantHelper, launcher: bin.launcher },
    completion: decision.completion,
    completionReasons: decision.reasons,
    exitCode: decision.exitCode,
    stop,
    cases,
    timing,
    fixtures: { created: accounting.objectsCreated + accounting.basesCreated, removed: accounting.removed + accounting.bases.filter((b) => b.status === 'removed').length, left: [...accounting.left, ...runLeft].map((l) => ({ where: `${l.caseId ?? 'run folder'} ${l.path ?? l.rel}`, reason: l.reason })), container: account === null ? 'none' : `${account.status}${account.reason === null ? '' : ` (${account.reason})`}` },
    inventory: { before: inventoryText(before), after: inventoryText(after), problems: reconciliation.problems },
    sanitization: [],
  };
  const ctx = sanitizeContext(process.env, REPO_ROOT, process.platform === 'win32');
  const shared = sanitizeValue(report, ctx);
  const json = `${JSON.stringify(shared, null, 2)}\n`;
  const md = renderMarkdown(shared, suite.text, suite.cases);
  report.sanitization = sanitizationFindings([json, md], ctx);
  if (report.sanitization.length > 0) {
    report.exitCode = 1;
    report.completion = 'HARNESS_ERROR';
    report.completionReasons.push(`the shareable report failed its check (${report.sanitization.join(', ')}) and was not written`);
  } else {
    fs.writeFileSync(path.join(runDir, 'report.json'), json);
    fs.writeFileSync(path.join(runDir, 'report.md'), md);
  }
  fs.writeFileSync(path.join(runDir, 'local-detail.json'), `${JSON.stringify(report, null, 2)}\n`);
  ledger.append({ event: 'run-complete' });
  o.log(`\n${report.completion}, exit ${report.exitCode}${report.completionReasons.length > 0 ? `\n${report.completionReasons.join('\n')}` : ''}\nShare only report.md from ${path.relative(REPO_ROOT, runDir)}\n`);
  return report;
}

/** File and line inside this repository, without the path above it. */
function where(e: unknown): string {
  const l = e instanceof Error ? (e.stack ?? '').split('\n').find((x) => /(?:src|test|tools)[\\/][\w\\/.-]+:\d+/.test(x)) : undefined;
  return /((?:src|test|tools)[\\/][\w\\/.-]+:\d+)/.exec(l ?? '')?.[1]?.replaceAll('\\', '/') ?? 'unknown';
}

export function listText(cases: readonly CaseDef[] = CASES, areas: Readonly<Record<number, string>> = AREAS): string {
  return `${cases.map((c) => `${c.id}  ${c.title}\n${c.claims.map((k) => `    [${k.area === 0 ? '-' : k.area}] ${k.id}: ${k.text}${k.optional === true ? ' (optional: depends on Windows)' : ''}${k.safety === true ? ' (safety: a failure stops the session)' : ''}`).join('\n')}`).join('\n')}\n\nAreas: ${Object.entries(areas).map(([n, a]) => `[${n === '0' ? '-' : n}] ${a}`).join('; ')}\n`;
}

/** Read-only: what the session would find, and the command it needs. */
export async function preview(fingerprint: string, helper: string, log: (s: string) => void, parts: SuiteParts = windowsParts(), command: (confirm: string) => string = runCommand): Promise<number> {
  const inv = await localFixtureInventory(parts.inventory);
  const local = await verifyLocalParent(parts.container);
  const ready = inv.status === 'collected' && inv.names.length === 0 && local.ok;
  log(`Source fingerprint: ${fingerprint}\nFixture helper:     ${helper}\nNode ${process.versions.node}, PowerShell ${(await parts.powershell()) ?? 'not read'}\nEarlier fixtures:   ${inventoryText(inv)}\nLocal folder:       ${local.ok ? 'verified' : `refused (${local.reason})`}\nNothing was created or changed.\n\n`);
  log(ready ? `Ready. The session's command, only with the owner's authorization for these two values:\n  ${command(confirmation(fingerprint, helper))}\n` : 'NOT READY. Stop and send these lines.\n');
  return ready ? 0 : 4;
}

export async function main(argv: readonly string[], log: (s: string) => void): Promise<number> {
  const { fingerprint } = sourceFingerprint(REPO_ROOT);
  const binaries = binaryFacts();
  const g = evaluateGate({ platform: process.platform, argv, env: process.env, fingerprint, nodeVersion: process.versions.node, binaries });
  if (!g.ok) {
    log(`Refused: ${g.reason}. Nothing was run.\n`);
    return 2;
  }
  if (g.mode === 'list') {
    log(listText());
    return 0;
  }
  if (g.mode === 'preview') return preview(fingerprint, binaries.testVariantHelper, log);
  return (await runSuite(windowsParts(), { fingerprint, log })).exitCode;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exitCode = await main(process.argv.slice(2), (s) => process.stdout.write(s));
