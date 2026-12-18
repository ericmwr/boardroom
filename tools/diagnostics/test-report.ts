/**
 * Runs the offline M0A test suite and saves a sanitized copy of its output.
 *
 *   npm run test:report
 *
 * Same tests as `npm test` (fake providers only). The output is passed
 * through the same redaction and self-check as the diagnostic reports, so
 * user-folder paths, the user name and the host name are removed before the
 * file is written to diagnostics-output/. Nothing is sent anywhere.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redact } from '../../src/m0/redact.ts';
import { REPO_ROOT } from './checks.ts';
import { ASSIGNMENT_ID, selfCheck, TOOL_VERSION } from './report.ts';
import { sourceInfo } from './source-info.ts';


async function main(): Promise<number> {
  const startedAt = new Date().toISOString();
  const src = sourceInfo(REPO_ROOT);
  process.stdout.write('Running the offline M0A test suite (fake providers only). This can take a few minutes on Windows.\n');
  const child = spawn(process.execPath, ['--test', '--test-concurrency=1', 'test/m0a/*.test.ts'], { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
  let out = '';
  child.stdout.on('data', (c: Buffer) => {
    out += c.toString();
    process.stdout.write('.');
  });
  child.stderr.on('data', (c: Buffer) => (out += c.toString()));
  const code = await new Promise<number | null>((r) => child.once('exit', (c) => r(c)));
  const header = [
    `# Boardroom M0A offline test output`,
    `# started ${startedAt}, ended ${new Date().toISOString()}`,
    `# platform ${process.platform} ${os.release()} ${os.arch()} (${os.version()}), node ${process.version}`,
    `# assignment ${ASSIGNMENT_ID}, tool ${TOOL_VERSION}`,
    `# source revision ${src.gitRevision ?? 'unavailable'} (${src.gitRevisionNote}); source fingerprint ${src.sourceFingerprint} (${src.fingerprintFiles} files)`,
    `# test runner exit code ${code}`,
    '',
  ].join('\n');
  const text = redact(header + out, { literals: [] });
  const findings = selfCheck([text], []).filter((f) => !f.includes('synthetic-sentinel'));
  const outDir = path.join(REPO_ROOT, 'diagnostics-output');
  fs.mkdirSync(outDir, { recursive: true });
  if (findings.length > 0) {
    process.stderr.write(`\nSelf-check found possibly sensitive content (${findings.join('; ')}). Output NOT saved.\n`);
    return 2;
  }
  const file = path.join(outDir, `boardroom-test-output-${startedAt.replace(/[:.]/g, '-')}.txt`);
  fs.writeFileSync(file, text);
  const summary = text.split('\n').filter((l) => /^ℹ (tests|pass|fail|skipped|cancelled)/.test(l));
  process.stdout.write(`\n\n${summary.join('\n')}\nTest output saved (review it before sharing):\n  ${path.relative(process.cwd(), file)}\n`);
  return code === 0 ? 0 : 1;
}

main().then(
  (c) => {
    process.exitCode = c;
  },
  (e: unknown) => {
    process.stderr.write(`test report failed: ${e instanceof Error ? e.message : 'unknown error'}\n`);
    process.exitCode = 1;
  },
);
