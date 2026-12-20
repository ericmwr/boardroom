/**
 * Fake native helper for the S3.2 wrapper tests (Assignment 005B.3C, EC-2
 * only). A real child process that speaks helper protocol 1 over real pipes
 * so NativeHelperSession is exercised end to end on Linux, with scripted
 * deviations. It creates nothing, touches no file and starts nothing.
 *
 *   node fake-native-helper.ts <scenario> <config JSON>
 *
 * config: { identity, ancestors, sddl? } for created results.
 */
import { CONTRACT_A_SDDL, createdLine, readyLine, refusedLine, unverifiableLine } from './protocol-lines.ts';

const scenario = process.argv[2] ?? 'ok';
const config = JSON.parse(process.argv[3] ?? '{}') as { identity?: { volumeSerial: string; fileId: string; creationTime?: string }; ancestors?: { volumeSerial: string; fileId: string }[]; sddl?: string };

const toFiletime = (ms: number): bigint => (BigInt(Math.floor(ms)) + 11644473600000n) * 10000n;
const started = toFiletime(Date.now() - process.uptime() * 1000);
const out = (s: string): void => {
  process.stdout.write(s);
};
const exit = (code: number): void => {
  process.stdout.end(() => process.exit(code));
};

if (scenario === 'never-exit') process.on('SIGTERM', () => undefined); // models a helper whose exit is never observed

const ready = readyLine({
  pid: scenario === 'wrong-pid' ? process.pid + 1 : process.pid,
  creationTime: scenario === 'bad-creation-time' ? '1' : scenario === 'future-creation-time' ? (started + 36_000_000_000n).toString() : scenario === 'leading-zero-creation-time' ? `0${started}` : started.toString(),
  variant: scenario === 'wrong-variant' ? 'test' : 'production',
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

let got = '';
const deadline = setTimeout(() => {
  out(`${refusedLine('deadline-exceeded')}\n`);
  exit(0);
}, 5000);
process.stdin.on('data', (b: Buffer) => {
  got += b.toString('latin1');
  if (got.length < 3 && 'go\n'.startsWith(got)) return;
  clearTimeout(deadline);
  if (got !== 'go\n') {
    out('{"protocol":1,"phase":"not-authorized","reason":"malformed"}\n');
    exit(3);
    return;
  }
  setTimeout(afterGo, 5); // a second message right behind go would arrive here first in a real pipe; not modelled
});
process.stdin.on('end', () => {
  if (got === 'go\n') return;
  clearTimeout(deadline);
  out('{"protocol":1,"phase":"not-authorized","reason":"eof"}\n');
  exit(3);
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
