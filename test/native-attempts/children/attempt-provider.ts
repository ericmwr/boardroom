/**
 * The fake provider of the attempt verification suite (Assignment 010D).
 * TEST FIXTURE ONLY: Node built-ins, no network, no authentication, no
 * genuine provider. The harness starts it as the one program its fake-only
 * policy names.
 *
 * Right after each exclusive creation it appends one evidence line (path below
 * its working directory, kind, identity) to a file in the run's own output
 * folder, so the suite can prove which objects are its own. It reports booleans
 * and process IDs, never a path.
 *
 * Arguments: <scenario> <evidence file>
 *   files        ordinary files here, in a subfolder and in TEMP; then a reply
 *   quiet        a reply only
 *   fail         one file, then exit code 3 without a reply
 *   wait         files, then waits until it is ended
 *   wait-child   the same, with a second process that keeps a file open
 *   leave-child  a reply and a normal exit while that second process runs on
 *   hold         (the second process)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Bounded lifetime: even without containment nothing here runs on for long. */
const LIFETIME_MS = 180_000;

const [scenario, evidenceFile] = process.argv.slice(2);
const cwd = process.cwd();

function say(o: object): void {
  fs.appendFileSync(evidenceFile!, `${JSON.stringify({ at: Date.now(), pid: process.pid, ...o })}\n`);
}
const idOf = (s: fs.BigIntStats): string => `${s.dev}:${s.ino}:${s.birthtimeNs}`;
function file(name: string, text: string): number {
  const fd = fs.openSync(path.join(cwd, ...name.split('/')), 'wx');
  say({ t: 'made', rel: name, kind: 'file', identity: idOf(fs.fstatSync(fd, { bigint: true })) });
  fs.writeSync(fd, text);
  return fd;
}
function folder(name: string): void {
  const p = path.join(cwd, ...name.split('/'));
  fs.mkdirSync(p);
  say({ t: 'made', rel: name, kind: 'dir', identity: idOf(fs.lstatSync(p, { bigint: true })) });
}
function ordinaryFiles(): void {
  fs.closeSync(file('note.txt', 'working file'));
  folder('sub');
  fs.closeSync(file('sub/deep.txt', 'deep'));
  fs.closeSync(file('tmp/scratch.bin', 'scratch'));
}
const same = (a: string | undefined, b: string): boolean => a !== undefined && fs.realpathSync.native(a).toLowerCase() === fs.realpathSync.native(b).toLowerCase();
function reply(): void {
  const facts = { t: 'facts', temp: same(process.env.TEMP, path.join(cwd, 'tmp')), tmp: same(process.env.TMP, path.join(cwd, 'tmp')), attemptFolder: /^a-[0-9a-f-]{36}$/.test(path.basename(cwd)) };
  say(facts);
  process.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: '00000000-0000-4000-8000-000000000000', total_cost_usd: 0 })}\n`);
}
function secondProcess(): Promise<void> {
  // Detached on Windows: it would outlive its parent, so only the job ends it.
  const c = spawn(process.execPath, [fileURLToPath(import.meta.url), 'hold', evidenceFile!], { cwd, stdio: ['ignore', 'pipe', 'ignore'], detached: process.platform === 'win32', windowsHide: true });
  return new Promise((r) => c.stdout!.once('data', () => (c.unref(), (c.stdout as unknown as { unref(): void }).unref(), r())));
}
const waitUntilEnded = (): void => void setTimeout(() => process.exit(4), LIFETIME_MS);

if (evidenceFile === undefined || !path.isAbsolute(evidenceFile) || !fs.existsSync(evidenceFile)) process.exit(9);
say({ t: 'start', role: scenario === 'hold' ? 'second' : 'provider' });
process.stdin.resume();
switch (scenario) {
  case 'quiet':
    reply();
    process.stdin.destroy();
    break;
  case 'files':
    ordinaryFiles();
    reply();
    process.stdin.destroy();
    break;
  case 'fail':
    fs.closeSync(file('note.txt', 'unfinished'));
    process.exitCode = 3;
    process.stdin.destroy();
    break;
  case 'wait':
    ordinaryFiles();
    say({ t: 'ready' });
    waitUntilEnded();
    break;
  case 'wait-child':
    ordinaryFiles();
    await secondProcess();
    say({ t: 'ready' });
    waitUntilEnded();
    break;
  case 'leave-child':
    await secondProcess();
    reply();
    process.stdin.destroy();
    break;
  case 'hold':
    file('held.txt', 'open'); // stays open until this process ends
    process.stdout.write('holding\n');
    waitUntilEnded();
    break;
  default:
    process.exit(9);
}
if (scenario !== undefined && !['wait', 'wait-child', 'hold'].includes(scenario)) say({ t: 'end' });
