/**
 * Test fixture for W12 (Assignment 004A): plays the Boardroom parent while it
 * is itself running inside an outer Job Object (the diagnostic starts this
 * file through a second copy of the containment launcher). It runs one
 * fake-provider "spawn-grandchild" attempt through the normal launch path,
 * presses Stop once the three fake processes are recorded and the diagnostic
 * has created <goFile> (004A.3: the diagnostic first captures the processes'
 * identities itself), prints one OUTER-JOB-RESULT line and exits. It never launches anything except the fake
 * provider.
 *
 * argv: <pidFile> <workRoot> [fakeLifetimeMs] [goFile]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { resolveExplicit } from '../../src/m0/resolve-executable.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import { DEFAULT_LIMITS } from '../../src/m0/types.ts';

const [pidFile, workRoot, lifetimeArg, goFile] = process.argv.slice(2);
if (pidFile === undefined || workRoot === undefined) {
  process.stderr.write('usage: outer-job-host <pidFile> <workRoot> [lifetimeMs]\n');
  process.exit(64);
}
const lifetime = lifetimeArg !== undefined && /^\d+$/.test(lifetimeArg) ? lifetimeArg : '60000';
const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-provider.mjs');
const registry = new AttemptRegistry();
registry.createRun('outer-run', 6);
const parentEnv: Record<string, string> = {};
for (const k of ['PATH', 'Path', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'SYSTEMROOT', 'USERPROFILE']) {
  const v = process.env[k];
  if (v !== undefined) parentEnv[k] = v;
}
const ac = new AbortController();
const attempt = runAttempt(
  {
    runId: 'outer-run',
    turnKey: 'turn-1',
    provider: 'fake',
    outputFormat: 'claude',
    executable: resolveExplicit('node', process.execPath),
    args: [fake, 'spawn-grandchild', '--pid-file', pidFile, '--lifetime', lifetime],
    env: buildChildEnv({ provider: 'fake', parentEnv, pathOverride: path.dirname(process.execPath) }),
    parentEnvNames: Object.keys(parentEnv),
    deadlineMs: 45_000,
    signal: ac.signal,
    maxStdinBytes: DEFAULT_LIMITS.maxStdinBytes,
    maxStdoutBytes: DEFAULT_LIMITS.maxStdoutBytes,
    maxStderrBytes: DEFAULT_LIMITS.maxStderrBytes,
  },
  { registry, policy: { mode: 'fake-only', fakeProviderScript: fake, nodeExecutable: process.execPath }, workRoot },
);
const started = Date.now();
const timer = setInterval(() => {
  let lines = 0;
  try {
    lines = fs.readFileSync(pidFile, 'utf8').split('\n').filter((l) => l.trim() !== '').length;
  } catch {
    lines = 0;
  }
  const go = goFile === undefined || fs.existsSync(goFile);
  if ((lines >= 3 && go) || Date.now() - started > 40_000) {
    clearInterval(timer);
    // Give the 1 s tracker a moment, as the other tree checks do.
    setTimeout(() => ac.abort(), 1_500);
  }
}, 100);
const r = await attempt;
const c = r.diagnostics.containment;
process.stdout.write(
  `OUTER-JOB-RESULT ${JSON.stringify({
    outcome: r.outcome,
    treeTerminated: String(r.treeTerminated),
    basis: c?.basis ?? null,
    coverage: r.diagnostics.termination?.coverage ?? null,
    launcherInJob: c?.launcherInJob ?? null,
    members: c?.jobMembersAtTermination ?? [],
    membersComplete: c?.jobMembersComplete ?? null,
    protocolViolation: c === null ? null : c.protocolViolation !== null,
  })}\n`,
);
process.exit(0);
