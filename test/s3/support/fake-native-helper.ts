/**
 * Fake native helper for the S3.2 wrapper tests (Assignment 005B.3C, EC-2
 * only). A real child process that speaks helper protocol 2 over real pipes
 * so NativeHelperSession is exercised end to end on Linux, with scripted
 * deviations. It creates nothing, touches no file and starts nothing.
 *
 *   node fake-native-helper.ts <scenario> <config JSON>
 *
 * config: { identity, ancestors, sddl? } for created results.
 */
import { AUTH_FRAME_MAX_BYTES, HELPER_PROTOCOL, parseAuthorizationFrame } from '../../../src/workroot/helper-protocol.ts';
import { CONTRACT_A_SDDL, createdLine, readyLine, refusedLine, unverifiableLine } from './protocol-lines.ts';

const scenario = process.argv[2] ?? 'ok';
const config = JSON.parse(process.argv[3] ?? '{}') as { identity?: { volumeSerial: string; fileId: string; creationTime?: string }; ancestors?: { volumeSerial: string; fileId: string }[]; sddl?: string; deadlineMs?: number; variant?: string };

const toFiletime = (ms: number): bigint => (BigInt(Math.floor(ms)) + 11644473600000n) * 10000n;
const started = toFiletime(Date.now() - process.uptime() * 1000);
const out = (s: string): void => {
  process.stdout.write(s);
};
const exit = (code: number): void => {
  process.stdout.end(() => process.exit(code));
};

if (scenario === 'never-exit') process.on('SIGTERM', () => undefined); // POSIX only: models a helper whose exit is never observed. On Windows kill() is TerminateProcess and cannot be ignored (A-028-02)

const ready = readyLine({
  pid: scenario === 'wrong-pid' ? process.pid + 1 : process.pid,
  creationTime: scenario === 'bad-creation-time' ? '1' : scenario === 'future-creation-time' ? (started + 36_000_000_000n).toString() : scenario === 'leading-zero-creation-time' ? `0${started}` : started.toString(),
  variant: scenario === 'wrong-variant' ? 'test' : (config.variant ?? 'production'),
});

function result(): string {
  const now = toFiletime(Date.now()).toString();
  const identity = { volumeSerial: config.identity?.volumeSerial ?? 'a1b2c3d4', fileId: config.identity?.fileId ?? '1f00', creationTime: config.identity?.creationTime ?? now };
  const ancestors = config.ancestors ?? [{ volumeSerial: 'a1b2c3d4', fileId: '5' }];
  if (scenario === 'refused') return refusedLine('exists', 183);
  if (scenario === 'unverifiable') return unverifiableLine(5);
  if (scenario === 'contradictory-identity') return createdLine({ identity: { ...identity, fileId: ancestors[0]!.fileId }, ancestors });
  if (scenario === 'contradictory-sddl') return createdLine({ identity, ancestors, sddl: CONTRACT_A_SDDL.replace('D:PAI', 'D:AI') });
  if (scenario === 'contradictory-volume') return createdLine({ identity: { ...identity, volumeSerial: 'beef' }, ancestors });
  if (scenario === 'oversize') return `${createdLine({ identity, ancestors }).slice(0, -1)},"pad":"${'p'.repeat(5000)}"}`;
  return createdLine({ identity, ancestors, sddl: config.sddl });
}

switch (scenario) {
  case 'silent':
    break; // no ready line; exits on end of input
  case 'missing-ready':
    out(`${result()}\n`);
    break;
  case 'duplicate-ready':
    out(`${ready}\n${ready}\n`);
    break;
  case 'non-ascii-ready':
    out(`${ready.replace('"ready"', '"r\u00e9ady"')}\n`);
    break;
  case 'cr-ready':
    out(`${ready}\r\n`);
    break;
  default:
    out(`${ready}\n`);
}

if (scenario === 'exit-before-go') exit(0);

// H5 (protocol 2): read standard input to its end, then accept exactly one complete frame
// whose chain equals the one this fake "pins" (config.ancestors), as the native helper does.
const chunks: Buffer[] = [];
let size = 0;
let settled = false;
const settle = (): boolean => {
  if (settled) return false;
  settled = true;
  clearTimeout(deadline);
  return true;
};
const deadline = setTimeout(() => {
  if (!settle()) return;
  out(`${refusedLine('deadline-exceeded')}\n`);
  exit(0);
}, config.deadlineMs ?? 5000);
process.stdin.on('data', (b: Buffer) => {
  if (settled) return;
  chunks.push(b);
  size += b.length;
  if (size > AUTH_FRAME_MAX_BYTES && settle()) {
    out(`{"protocol":${HELPER_PROTOCOL},"phase":"not-authorized","reason":"malformed"}\n`);
    exit(3);
  }
});
process.stdin.on('end', () => {
  if (!settle()) return;
  const parsed = parseAuthorizationFrame(Buffer.concat(chunks));
  if (parsed.kind !== 'ok') {
    const reason = parsed.kind === 'empty' ? 'eof' : parsed.kind;
    out(`{"protocol":${HELPER_PROTOCOL},"phase":"not-authorized","reason":"${reason}"}\n`);
    exit(3);
    return;
  }
  const pinned = config.ancestors ?? [{ volumeSerial: 'a1b2c3d4', fileId: '5' }];
  if (scenario !== 'ignore-chain' && (parsed.ancestors.length !== pinned.length || parsed.ancestors.some((a, i) => a.volumeSerial !== pinned[i]!.volumeSerial || a.fileId !== pinned[i]!.fileId))) {
    out(`${refusedLine('ancestor-identity-mismatch')}\n`);
    exit(0);
    return;
  }
  setTimeout(afterGo, 5);
});

function afterGo(): void {
  switch (scenario) {
    case 'truncated':
      out(result().slice(0, 40));
      exit(0);
      return;
    case 'extra-output':
      out(`${result()}\n${ready}\n`);
      exit(0);
      return;
    case 'pinned': // 008D: the test variant's signal-after-pin
      out(`{"protocol":${HELPER_PROTOCOL},"phase":"pinned"}\n`);
      setTimeout(() => {
        out(`${result()}\n`);
        exit(0);
      }, 50);
      return;
    case 'too-many-lines':
      out(`${result()}\n{}\n{}\n`);
      exit(0);
      return;
    case 'stderr':
      out(`${result()}\n`);
      process.stderr.write('diagnostic\n', () => exit(0));
      return;
    case 'exit-code':
      out(`${result()}\n`);
      exit(1);
      return;
    case 'no-result':
      exit(0);
      return;
    case 'never-exit':
      out(`${result()}\n`);
      setInterval(() => undefined, 1000);
      return;
    default:
      out(`${result()}\n`);
      exit(0);
  }
}
