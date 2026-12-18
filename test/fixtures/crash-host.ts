/**
 * Test fixture for T22 (parent crash). This process plays the role of the
 * Boardroom parent: it journals an attempt, launches the fake provider
 * "spawn-grandchild" scenario through the real launch path, prints READY once
 * the attempt and its descendants are journaled, and then waits to be killed
 * by the test. It never launches anything except the fake provider.
 *
 * argv: <journalPath> <pidFile> <workRoot> [faultMode|none] [fakeLifetimeMs]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { resolveExplicit } from '../../src/m0/resolve-executable.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import { DEFAULT_LIMITS } from '../../src/m0/types.ts';

const [journalPath, pidFile, workRoot, faultArg, lifetimeArg] = process.argv.slice(2);
const faultMode = faultArg === 'none' ? undefined : faultArg;
/** Bounded lifetime passed to the fake processes (002.2). */
const fakeLifetime = lifetimeArg !== undefined && /^\d+$/.test(lifetimeArg) ? lifetimeArg : '120000';
/**
 * Optional fault injection (T27): end this process abruptly at a chosen point
 * of the launch sequence, as a crash would.
 *   crash-after-dispatch          dispatch journaled, process not yet created
 *   crash-after-spawn             process created, PID not yet journaled
 *   crash-before-identity         PID journaled, start token not yet journaled
 */
/**
 * Stage instrumentation (002.3): before ending, append one sanitized line to
 * <workRoot>/stage.jsonl naming the stage reached and, once it exists, the
 * child's PID. It holds no environment, path or user data. Tests use it to
 * tell "the child was never created" apart from "the child was created and
 * then ended" when no PID file appears.
 */
const stageFile = workRoot !== undefined ? path.join(workRoot, 'stage.jsonl') : undefined;
const stage = (name: string, childPid?: number): void => {
  if (stageFile === undefined) return;
  try {
    fs.appendFileSync(stageFile, JSON.stringify({ stage: name, ...(childPid !== undefined ? { childPid } : {}), platform: process.platform }) + '\n');
  } catch {
    /* instrumentation must never change the fault being injected */
  }
};
const crash = (name: string) => (childPid?: number): never => {
  stage(name, childPid);
  return process.exit(71);
};
const faultHooks =
  faultMode === 'crash-after-dispatch'
    ? { afterDispatch: crash('after-dispatch') }
    : faultMode === 'crash-after-spawn'
      ? { afterSpawnBeforeRecord: crash('after-spawn-before-record') }
      : faultMode === 'crash-before-identity'
        ? { afterSpawnRecordedBeforeIdentity: crash('after-spawn-recorded-before-identity') }
        : undefined;
if (faultMode !== undefined && faultHooks === undefined) {
  process.stderr.write('unknown fault mode\n');
  process.exit(64);
}
if (journalPath === undefined || pidFile === undefined || workRoot === undefined) {
  process.stderr.write('usage: crash-host <journal> <pidFile> <workRoot>\n');
  process.exit(64);
}
const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-provider.mjs');
const registry = new AttemptRegistry({ journalPath });
registry.createRun('crash-run', 6);
const parentEnv: Record<string, string> = {};
for (const k of ['PATH', 'Path', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'SYSTEMROOT', 'USERPROFILE']) {
  const v = process.env[k];
  if (v !== undefined) parentEnv[k] = v;
}
void runAttempt(
  {
    runId: 'crash-run',
    turnKey: 'turn-1',
    provider: 'fake',
    outputFormat: 'claude',
    executable: resolveExplicit('node', process.execPath),
    args: [fake, 'spawn-grandchild', '--pid-file', pidFile, '--lifetime', fakeLifetime],
    env: buildChildEnv({ provider: 'fake', parentEnv, pathOverride: path.dirname(process.execPath) }),
    parentEnvNames: Object.keys(parentEnv),
    deadlineMs: 60_000,
    maxStdinBytes: DEFAULT_LIMITS.maxStdinBytes,
    maxStdoutBytes: DEFAULT_LIMITS.maxStdoutBytes,
    maxStderrBytes: DEFAULT_LIMITS.maxStderrBytes,
  },
  { registry, policy: { mode: 'fake-only', fakeProviderScript: fake, nodeExecutable: process.execPath }, workRoot, ...(faultHooks !== undefined ? { faultHooks } : {}) },
);
const timer = setInterval(() => {
  const a = registry.attempts()[0];
  if (a !== undefined && a.root !== null && a.root.startToken !== null && a.descendants.length >= 2) {
    clearInterval(timer);
    process.stdout.write('READY\n');
  }
}, 50);
setTimeout(() => process.exit(70), 60_000);
