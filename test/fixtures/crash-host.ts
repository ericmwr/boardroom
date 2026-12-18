/**
 * Test fixture for T22 (parent crash). This process plays the role of the
 * Boardroom parent: it journals an attempt, launches the fake provider
 * "spawn-grandchild" scenario through the real launch path, prints READY once
 * the attempt and its descendants are journaled, and then waits to be killed
 * by the test. It never launches anything except the fake provider.
 *
 * argv: <journalPath> <pidFile> <workRoot>
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttemptRegistry } from '../../src/m0/attempt-registry.ts';
import { buildChildEnv } from '../../src/m0/child-env.ts';
import { resolveExplicit } from '../../src/m0/resolve-executable.ts';
import { runAttempt } from '../../src/m0/spawn-attempt.ts';
import { DEFAULT_LIMITS } from '../../src/m0/types.ts';

const [journalPath, pidFile, workRoot] = process.argv.slice(2);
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
    args: [fake, 'spawn-grandchild', '--pid-file', pidFile],
    env: buildChildEnv({ provider: 'fake', parentEnv, pathOverride: path.dirname(process.execPath) }),
    parentEnvNames: Object.keys(parentEnv),
    deadlineMs: 60_000,
    maxStdinBytes: DEFAULT_LIMITS.maxStdinBytes,
    maxStdoutBytes: DEFAULT_LIMITS.maxStdoutBytes,
    maxStderrBytes: DEFAULT_LIMITS.maxStderrBytes,
  },
  { registry, policy: { mode: 'fake-only', fakeProviderScript: fake, nodeExecutable: process.execPath }, workRoot },
);
const timer = setInterval(() => {
  const a = registry.attempts()[0];
  if (a !== undefined && a.root !== null && a.descendants.length >= 2) {
    clearInterval(timer);
    process.stdout.write('READY\n');
  }
}, 50);
setTimeout(() => process.exit(70), 60_000);
