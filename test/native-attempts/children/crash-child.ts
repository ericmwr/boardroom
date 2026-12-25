/**
 * Test-owned second process of the attempt verification suite (Assignment
 * 010D; Windows only; the cloud rehearsal has its own entry file). Does
 * nothing unless it was started by a run whose gate passed: the request must
 * name a run folder of this suite whose gate.json holds the same random token
 * (the rule of the S3 writer child).
 */
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, windowsBoundaryPorts } from '../../native-s3/support/native-env.ts';
import type { CrashRequest } from '../support/bench.ts';
import { crashChild, refuse } from '../support/crash.ts';
import { OUTPUT_ROOT } from '../support/gate.ts';
import { nativePlatform, type NativeSpec } from '../support/native-platform.ts';

if (process.platform !== 'win32') refuse('windows only');
if (process.env.NODE_TEST_CONTEXT !== undefined) refuse('never under the test runner');
let req: CrashRequest;
try {
  req = JSON.parse(process.argv[2] ?? '') as CrashRequest;
  const gate = JSON.parse(fs.readFileSync(path.join(req.runDir, 'gate.json'), 'utf8')) as { token?: string };
  if (path.dirname(req.runDir) !== path.join(REPO_ROOT, OUTPUT_ROOT) || typeof gate.token !== 'string' || gate.token.length < 32 || gate.token !== req.token) refuse('not a request of a running suite');
} catch {
  refuse('no valid request');
}
await crashChild(req, windowsBoundaryPorts(), nativePlatform(req.platform as NativeSpec));
