/**
 * Simulated creation helper for the S3.3 integration tests (Assignment
 * 005B.3D, EC-2 only). A real child process that speaks helper protocol 2
 * over real pipes (ready line, one authorization frame then end of input,
 * one result line, exit 0), started through the production wrapper with an
 * injected spawn function: the production binary is hashed, never run.
 *
 * Its only file-system effect is the one creation the real helper makes:
 * one non-recursive mkdir of the configured host path, which the test maps
 * from the simulated drive inside a disposable fixture (never outside it).
 * Before creating it compares the frame's ancestor chain with the chain it
 * observes itself (A-023-01) and refuses on a mismatch, as the native
 * helper does. It reports the identity with the same mapping production
 * uses (file-identity.ts). It proves nothing about Windows or NTFS.
 *
 *   node fake-mkdir-helper.ts <config JSON>
 *   config: { hostTarget, hostChain: string[] (drive root .. parent), sddl, scenario? }
 */
import fs from 'node:fs';
import { ancestorIdentityFromStats, fileIdentityFromStats } from '../../../src/workroot/file-identity.ts';
import { HELPER_PROTOCOL, parseAuthorizationFrame } from '../../../src/workroot/helper-protocol.ts';
import { createdLine, readyLine, refusedLine } from './protocol-lines.ts';

/** The two test-variant faults that are simulation-only since 008A (4C-4, P-b), as helper.c performs them after the creation. */
export type HelperFault = 'none' | 'exit-after-create' | 'bad-output';

const config = JSON.parse(process.argv[2] ?? '{}') as { hostTarget: string; hostChain: string[]; sddl: string; scenario?: HelperFault };
const toFiletime = (ms: number): bigint => (BigInt(Math.floor(ms)) + 11644473600000n) * 10000n;
const started = toFiletime(Date.now() - process.uptime() * 1000);
const exit = (code: number): void => {
  process.stdout.end(() => process.exit(code));
};

process.stdout.write(`${readyLine({ pid: process.pid, creationTime: started.toString() })}\n`);
const chunks: Buffer[] = [];
process.stdin.on('data', (b: Buffer) => chunks.push(b));
process.stdin.on('end', () => {
  const parsed = parseAuthorizationFrame(Buffer.concat(chunks));
  if (parsed.kind !== 'ok') {
    process.stdout.write(`{"protocol":${HELPER_PROTOCOL},"phase":"not-authorized","reason":"${parsed.kind === 'empty' ? 'eof' : parsed.kind}"}\n`);
    exit(3);
    return;
  }
  const pinned = config.hostChain.map((p) => ancestorIdentityFromStats(fs.lstatSync(p, { bigint: true })));
  if (parsed.ancestors.length !== pinned.length || parsed.ancestors.some((a, i) => a.volumeSerial !== pinned[i]!.volumeSerial || a.fileId !== pinned[i]!.fileId)) {
    process.stdout.write(`${refusedLine('ancestor-identity-mismatch')}\n`);
    exit(0);
    return;
  }
  try {
    fs.mkdirSync(config.hostTarget, { mode: 0o700 }); // exactly one creation call, non-recursive
  } catch (e) {
    process.stdout.write(`${refusedLine((e as NodeJS.ErrnoException).code === 'EEXIST' ? 'exists' : 'os-error', 183)}\n`);
    exit(0);
    return;
  }
  if (config.scenario === 'exit-after-create') process.exit(70); // HP_EXIT_FAULT, no result line
  if (config.scenario === 'bad-output') {
    process.stdout.write('{"protocol":1,"phase":"result","outcome":\n');
    exit(0);
    return;
  }
  const identity = fileIdentityFromStats(fs.lstatSync(config.hostTarget, { bigint: true }));
  process.stdout.write(`${createdLine({ identity, ancestors: pinned, sddl: config.sddl })}\n`);
  exit(0);
});
