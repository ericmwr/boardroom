#!/usr/bin/env node
// Cloud fake of boardroom-job-launcher.exe (Assignment 004A). TEST FIXTURE ONLY.
//
// It speaks the launcher's control protocol (native/win-job-launcher/PROTOCOL.md)
// on file descriptor 3 so the TypeScript client and the Windows branch of
// runAttempt can be tested on Linux. It is NOT containment: a POSIX process
// group stands in for the Job Object, and a process that starts its own
// session (for example a detached grandchild) is outside that group. Only
// native Windows runs of the real launcher are evidence of containment.
//
// Accepted only through ContainmentConfig.expectedVariant 'cloud-fake', which
// the harness refuses on real Windows.
//
// Arguments: --protocol 1 --app <b64url UTF-16LE> --cmdline <b64url UTF-16LE>
//            --attempt <id> [--fake-mode <mode>]
//            [--fake-target <script> --fake-target-arg <text>]: start this Node
//            script with the program's own arguments instead of the program
//            (011A: the approved "claude.exe" of a fixture is never executed)
// Modes:     normal (default) | setup-failed:<stage> | no-ready | ignore-terminate |
//            skip-terminate | malformed-ready | oversized-message | wrong-variant |
//            crash-after-ready | exit-without-report | extra-field |
//            run3-malformed-terminating (the 004A RC-1 line)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { parseWindowsCommandLine } from '../../src/m0/windows-cmdline.ts';

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
};
const mode = opt('fake-mode') ?? 'normal';
const CTL = 3;
// A libuv stream over the inherited descriptor (a blocking fs read would keep
// this process from exiting while a read is pending).
const ctl = new net.Socket({ fd: CTL, readable: true, writable: true });
ctl.on('error', () => undefined);

function send(obj) {
  return new Promise((resolve) => {
    try {
      ctl.write((typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n', () => resolve());
    } catch {
      resolve();
    }
  });
}
async function sendAndExit(obj, code) {
  await send(obj);
  process.exit(code);
}

const decode = (v) => (v === undefined ? null : Buffer.from(v, 'base64url').toString('utf16le'));
const app = decode(opt('app'));
const cmdline = decode(opt('cmdline'));
const attempt = opt('attempt');
const parsed = cmdline === null ? [] : parseWindowsCommandLine(cmdline);
const onLine = [];
if (opt('protocol') !== '1' || app === null || cmdline === null || attempt === undefined || parsed[0] !== app) {
  await sendAndExit({ t: 'setup-failed', stage: 'arguments', win32: 0, simulated: false }, 5);
} else if (mode.startsWith('setup-failed:')) {
  await sendAndExit({ t: 'setup-failed', stage: mode.slice('setup-failed:'.length), win32: 5, simulated: true }, 1);
}

// Control-channel input.
let inBuf = '';
const input = ctl;
let eof = false;
input.on('data', (c) => {
  inBuf += c.toString('utf8');
  for (;;) {
    const nl = inBuf.indexOf('\n');
    if (nl < 0) break;
    const line = inBuf.slice(0, nl);
    inBuf = inBuf.slice(nl + 1);
    for (const f of onLine) f(line);
  }
});
const onEof = () => {
  if (eof) return;
  eof = true;
  for (const f of onLine) f(null);
};
input.on('end', onEof);
input.on('close', onEof);

if (mode === 'no-ready') {
  onLine.push((l) => {
    if (l === null) process.exit(3);
  });
  setInterval(() => {}, 1000);
} else {
  // "Job": the provider leads its own process group.
  const target = opt('fake-target');
  if (opt('fake-app-note') !== undefined) fs.appendFileSync(opt('fake-app-note'), `${app}\n`); // which program was named (016D-1A)
  const [file, args] = target === undefined ? [app, parsed.slice(1)] : [process.execPath, [target, opt('fake-target-arg') ?? '', ...parsed.slice(1)]];
  const child = spawn(file, args, { stdio: ['inherit', 'inherit', 'inherit'], detached: true, windowsHide: true });
  const pgid = child.pid;
  const groupPids = () => {
    const out = [];
    try {
      for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        try {
          const raw = fs.readFileSync(`/proc/${name}/stat`, 'utf8');
          const f = raw.slice(raw.lastIndexOf(')') + 2).split(' ');
          if (Number(f[2]) === pgid && f[0] !== 'Z') out.push(Number(name));
        } catch {
          /* gone */
        }
      }
    } catch {
      /* no /proc */
    }
    return out;
  };
  // Emulates kill-on-close: when this process is ended through its handle, the "job" ends with it.
  const killGroup = () => {
    try {
      process.kill(-pgid, 'SIGKILL');
    } catch {
      /* gone */
    }
  };
  process.on('SIGTERM', () => {
    killGroup();
    process.exit(143);
  });
  let providerDone = false;
  let providerCode = 0;
  child.on('exit', (code) => {
    providerDone = true;
    providerCode = code ?? 1;
    send({ t: 'exited', code: providerCode, active: groupPids().length });
  });

  const ready = { t: 'ready', protocol: 1, v: '1.1.0', variant: mode === 'wrong-variant' ? 'production' : 'cloud-fake', attempt, pid: pgid, created: 0, limits: 'kill-on-close,die-on-unhandled-exception,no-breakaway', inJob: true, launcherInJob: false };
  if (mode === 'malformed-ready') send('{"t":"ready",');
  else if (mode === 'oversized-message') send('x'.repeat(4096));
  else if (mode === 'extra-field') send({ ...ready, extra: 1 });
  else send(JSON.stringify(ready).replace('"created":0', '"created":133000000000000000'));
  if (mode === 'crash-after-ready' || mode === 'exit-without-report') {
    setTimeout(() => {
      try {
        process.kill(-pgid, 'SIGKILL');
      } catch {
        /* gone */
      }
      process.exit(mode === 'crash-after-ready' ? 137 : 0);
    }, 300);
  }

  let terminating = false;
  const finish = async (reason) => {
    if (terminating) return;
    terminating = true;
    if (mode === 'ignore-terminate' && reason !== 'channel-closed') return; // hangs until killed
    const pids = groupPids();
    if (mode === 'run3-malformed-terminating') {
      // The exact shape the 004A launcher (RC-1) produced with two or more job members.
      send(`{"t":"terminating","reason":"${reason}","active":${pids.length},"pids":[${pids[0] ?? 1},,"pids":[],"pidsTotal":null}`);
    } else {
      send({ t: 'terminating', reason, active: pids.length, pids: pids.slice(0, 64), pidsTotal: pids.length, pidsComplete: pids.length <= 64 });
    }
    const t0 = Date.now();
    if (mode !== 'skip-terminate') {
      try {
        process.kill(-pgid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
    let left = groupPids().length;
    const bound = mode === 'skip-terminate' ? 1_000 : 5_000;
    while (left > 0 && Date.now() - t0 < bound) {
      await new Promise((r) => setTimeout(r, 25));
      left = groupPids().length;
    }
    if (left === 0) await send({ t: 'job-empty', activeBefore: pids.length, ms: Date.now() - t0 });
    else {
      const rest = groupPids();
      await send({ t: 'job-not-empty', active: left, ms: Date.now() - t0, pids: rest.slice(0, 64), pidsTotal: rest.length, pidsComplete: rest.length <= 64 });
    }
    if (left > 0) {
      // As with the real launcher, closing the job kills what is left.
      try {
        process.kill(-pgid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
    process.exit(left > 0 ? 3 : providerDone ? providerCode : 2);
  };
  onLine.push((l) => {
    if (l === null) return void finish('channel-closed');
    const m = /^\{"t":"terminate","reason":"(cancelled|timed_out|attempt-end|shutdown)"\}$/.exec(l);
    if (m === null) {
      send({ t: 'protocol-error', detail: 'unknown-message' });
      return void finish('protocol-error');
    }
    void finish(m[1]);
  });
}
