#!/usr/bin/env node
// Fake provider client for the M0A offline harness.
//
// It is NOT an AI provider and never touches the network (no network modules
// are imported). It is driven by a scenario name in argv[2]. Every idle
// process it creates exits on its own after a safety lifetime so a failed test
// cannot leave a process running forever.
//
// Usage: node fake-provider.mjs <scenario> [options]
//
// Bounded lifetime (Assignment 002.2): every process exits on its own no
// later than --lifetime <ms> after it starts (default 120000, accepted range
// 1000 to 120000). The option is passed on to every descendant, including
// detached ones, and a hard cap timer covers every scenario and exceptional
// path. Cleanup code relies on this bound when it may not force-terminate a
// process whose ownership cannot be independently established.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const FIXTURES = path.join(path.dirname(SELF), 'provider-output');
const DEFAULT_LIFETIME_MS = 120_000;

const scenario = process.argv[2] ?? '';
const rest = process.argv.slice(3);

function opt(name, fallback) {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && i + 1 < rest.length ? rest[i + 1] : fallback;
}

const SAFETY_LIFETIME_MS = (() => {
  const v = Number(opt('lifetime', String(DEFAULT_LIFETIME_MS)));
  return Number.isInteger(v) && v >= 1_000 && v <= DEFAULT_LIFETIME_MS ? v : DEFAULT_LIFETIME_MS;
})();
// Hard cap for every scenario (unref: it never keeps a finished process alive).
setTimeout(() => process.exit(0), SAFETY_LIFETIME_MS).unref();

const format = opt('format', 'claude');

function fixture(kind) {
  const ext = format === 'codex' ? 'jsonl' : 'json';
  return fs.readFileSync(path.join(FIXTURES, `${format}-${kind}.${ext}`), 'utf8');
}

function reply(text) {
  const escaped = JSON.stringify(String(text)).slice(1, -1);
  process.stdout.write(fixture('success').split('{{TEXT}}').join(escaped));
}

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks)));
    process.stdin.on('error', () => resolve(Buffer.concat(chunks)));
  });
}

function recordPid(role) {
  const file = opt('pid-file');
  if (file) fs.appendFileSync(file, `${role} ${process.pid}\n`);
}

function idleForever() {
  setInterval(() => {}, 1000);
  setTimeout(() => process.exit(0), SAFETY_LIFETIME_MS);
}

function spawnSelf(role, extraArgs, options) {
  return spawn(process.execPath, [SELF, role, ...extraArgs], { windowsHide: true, ...options });
}

function passThrough() {
  const out = [];
  for (const k of ['pid-file', 'middle-lifetime', 'format', 'lifetime', 'probe']) {
    const v = opt(k);
    if (v !== undefined) out.push(`--${k}`, v);
  }
  return out;
}

async function main() {
  switch (scenario) {
    case 'echo': {
      const input = await readStdin();
      reply(input.toString('utf8'));
      return;
    }
    case 'stdin-stats': {
      const input = await readStdin();
      reply(JSON.stringify({ bytes: input.length, sha256: createHash('sha256').update(input).digest('hex') }));
      return;
    }
    case 'fixture': {
      process.stdout.write(fixture(opt('kind', 'success')).split('{{TEXT}}').join('fixture reply'));
      process.exitCode = Number(opt('exit', '0'));
      return;
    }
    case 'refusal':
      process.stdout.write(fixture('refusal'));
      return;
    case 'invalid-json':
      process.stdout.write(fixture('truncated'));
      return;
    case 'auth-fail':
      process.stdout.write(fixture('auth-error'));
      process.exitCode = Number(opt('exit', '1'));
      return;
    case 'rate-limit':
      process.stdout.write(fixture('quota-error'));
      process.exitCode = Number(opt('exit', '1'));
      return;
    case 'exit-code':
      reply('exit-code scenario');
      process.exitCode = Number(opt('exit', '0'));
      return;
    case 'slow':
      setTimeout(() => reply('too late'), 60_000);
      return;
    case 'stream-forever': {
      let n = 0;
      setInterval(() => process.stdout.write(`chunk ${n++}\n`), 100);
      setTimeout(() => process.exit(0), SAFETY_LIFETIME_MS);
      return;
    }
    case 'big-output': {
      const bytes = Number(opt('bytes', '2000000'));
      process.stdout.write('x'.repeat(bytes));
      return;
    }
    case 'stderr-noise': {
      process.stderr.write(String(opt('stderr-text', 'warning: example')) + '\n');
      reply('stdout reply');
      return;
    }
    case 'env-dump-names': {
      const names = Object.keys(process.env).sort();
      const sentinelValueCount = Object.values(process.env).filter((v) => typeof v === 'string' && v.includes('SENTINEL')).length;
      reply(JSON.stringify({ names, sentinelValueCount }));
      return;
    }
    case 'work-files': {
      // 010B: leaves ordinary files in the working directory and in TEMP, and reports where they went.
      const tmp = process.env.TEMP ?? '';
      fs.writeFileSync('note.txt', 'working file');
      fs.mkdirSync('sub/inner', { recursive: true });
      fs.writeFileSync('sub/inner/deep.txt', 'deep');
      fs.writeFileSync(path.join(tmp, 'scratch.bin'), 'scratch');
      reply(JSON.stringify({ cwd: process.cwd(), entries: fs.readdirSync('.').sort(), TEMP: tmp, TMP: process.env.TMP ?? '', osTmp: os.tmpdir(), git: Object.keys(process.env).filter((k) => k.startsWith('GIT_')).length }));
      return;
    }
    case 'args-echo': {
      reply(JSON.stringify({ argv: rest }));
      return;
    }
    case 'whoami': {
      const env = {};
      for (const k of ['BOARDROOM_CHANNEL_MARKER', 'BOARDROOM_ATTEMPT_ID', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'GROK_HOME']) {
        if (process.env[k] !== undefined) env[k] = process.env[k];
      }
      reply(JSON.stringify({ cwd: process.cwd(), cwdEntries: fs.readdirSync(process.cwd()), env, argv: rest }));
      return;
    }
    case 'crash': {
      process.stdout.write('{"type":"result","subtype":"success","is_error":false,"result":"partial');
      // Abrupt termination mid-output (POSIX: SIGKILL; Windows: TerminateProcess).
      setTimeout(() => process.kill(process.pid, 'SIGKILL'), 20);
      return;
    }
    case 'spawn-grandchild': {
      recordPid('root');
      spawnSelf('__tree-middle', passThrough(), { stdio: ['ignore', 'inherit', 'inherit'] });
      idleForever();
      return;
    }
    case '__tree-middle': {
      recordPid('middle');
      spawnSelf('__tree-leaf', passThrough(), { stdio: ['ignore', 'inherit', 'inherit'] });
      idleForever();
      return;
    }
    case '__tree-leaf': {
      recordPid('leaf');
      idleForever();
      return;
    }
    case 'detached-grandchild': {
      recordPid('root');
      spawnSelf('__detach-middle', passThrough(), { stdio: ['ignore', 'inherit', 'inherit'] });
      idleForever();
      return;
    }
    case '__detach-middle': {
      recordPid('middle');
      // The grandchild breaks away: own process group / session (POSIX) or no
      // console (Windows), no shared pipes, and it is not waited for.
      const leaf = spawnSelf('__tree-leaf', passThrough(), { stdio: 'ignore', detached: true });
      leaf.unref();
      const lifetime = Number(opt('middle-lifetime', '1500'));
      setTimeout(() => process.exit(0), lifetime);
      return;
    }
    // ---- Assignment 004A (Windows containment evidence; fixtures only) ----
    case 'exit-leave-detached': {
      // The root replies and exits normally, leaving a detached leaf behind (W10).
      recordPid('root');
      const leaf = spawnSelf('__tree-leaf', passThrough(), { stdio: 'ignore', detached: true });
      leaf.unref();
      setTimeout(() => reply('left a detached leaf'), 1500);
      return;
    }
    case 'probe': {
      // Runs the test-only breakaway-probe.exe inside the attempt (W9a, W9b, W13).
      //   --probe-mode --job-handles  replies with the probe's JSON line when it exits (W13).
      //   --probe-mode --direct       W9a: the probe is started DETACHED, so Node does not put
      //                               it in its own job and Boardroom's job is its immediate job.
      //   --probe-mode --nested       W9b: the probe is started normally, inside Node's own job
      //                               (which permits breakaway), nested in Boardroom's job.
      // For --direct and --nested (004A.3, C-4) the probe's line is written to --probe-out, the
      // PIDs it reports are claimed in --pid-file (roles probe, breakaway-child, control-child),
      // and this root stays alive until Stop (bounded by --lifetime).
      recordPid('root');
      const probe = opt('probe');
      const mode = opt('probe-mode', '--job-handles');
      if (!probe || !['--job-handles', '--direct', '--nested'].includes(mode)) {
        process.stderr.write('fake-provider: probe path or mode missing\n');
        process.exitCode = 64;
        return;
      }
      // fd 3 must not be usable here: the launcher passes only stdin, stdout and stderr.
      let fd3 = 'closed';
      try {
        fs.fstatSync(3);
        fd3 = 'open';
      } catch (e) {
        fd3 = e && e.code === 'EBADF' ? 'closed' : `error:${e && e.code}`;
      }
      if (mode === '--job-handles') {
        const child = spawn(probe, [mode], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
        const chunks = [];
        child.stdout.on('data', (c) => chunks.push(c));
        child.on('exit', () => {
          let parsed = null;
          try {
            parsed = JSON.parse(Buffer.concat(chunks).toString('utf8').trim());
          } catch {
            parsed = null;
          }
          reply(JSON.stringify({ probe: parsed, fd3 }));
        });
        child.on('error', (e) => reply(JSON.stringify({ probe: null, error: e.code ?? 'spawn-failed', fd3 })));
        return;
      }
      const outFile = opt('probe-out');
      const hold = String(Math.min(20_000, Math.max(0, Number(opt('probe-hold-ms', '20000')) || 0)));
      if (!outFile || !opt('pid-file')) {
        process.stderr.write('fake-provider: --probe-out and --pid-file are required\n');
        process.exitCode = 64;
        return;
      }
      const child = spawn(probe, [mode, '--hold-ms', hold], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, detached: mode === '--direct' });
      let buf = '';
      let done = false;
      const finish = (obj) => {
        if (done) return;
        done = true;
        const file = opt('pid-file');
        const lines = [];
        if (obj && Number.isInteger(obj.probePid) && obj.probePid > 0) lines.push(`probe ${obj.probePid}`);
        for (const [key, role] of [['breakaway', 'breakaway-child'], ['control', 'control-child']]) {
          const pid = obj && obj[key] && obj[key].childPid;
          if (Number.isInteger(pid) && pid > 0) lines.push(`${role} ${pid}`);
        }
        if (lines.length > 0) fs.appendFileSync(file, lines.join('\n') + '\n');
        fs.writeFileSync(outFile, JSON.stringify({ probe: obj, fd3, claims: lines.length }));
        idleForever();
      };
      child.stdout.on('data', (c) => {
        buf += c.toString('utf8');
        const nl = buf.indexOf('\n');
        if (nl < 0) return;
        let parsed = null;
        try {
          parsed = JSON.parse(buf.slice(0, nl));
        } catch {
          parsed = null;
        }
        finish(parsed);
      });
      child.on('exit', () => finish(null));
      child.on('error', () => finish(null));
      return;
    }
    case 'wmi-escape': {
      // DOCUMENTED LIMITATION demonstration (W17, opt-in): starts a leaf through
      // WMI Win32_Process.Create, which does not make it a descendant, so it is
      // outside the attempt's job. The leaf has the bounded lifetime like every fake.
      recordPid('root');
      const pidFile = opt('pid-file');
      const lifetime = String(SAFETY_LIFETIME_MS);
      const q = (v) => `"${v}"`;
      const cmd = [q(process.execPath), q(SELF), '__wmi-leaf', '--pid-file', q(pidFile ?? ''), '--lifetime', lifetime].join(' ');
      const ps = [
        `$s = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ShowWindow=[uint16]0} -ClientOnly`,
        `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='${cmd.replace(/'/g, "''")}'; ProcessStartupInformation=$s}`,
        `[Console]::Out.Write([string]$r.ReturnValue)`,
      ].join('; ');
      const root = process.env.SystemRoot ?? 'C:\\Windows';
      const psExe = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const child = spawn(psExe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      const out = [];
      child.stdout.on('data', (c) => out.push(c));
      child.on('exit', () => {
        process.stdout.write(`wmi-create-return ${Buffer.concat(out).toString('utf8').trim()}\n`);
        idleForever();
      });
      child.on('error', () => idleForever());
      return;
    }
    case '__wmi-leaf': {
      recordPid('wmi-leaf');
      idleForever();
      return;
    }
    case 'late-output': {
      let n = 0;
      const t = setInterval(() => process.stdout.write(`working ${n++}\n`), 100);
      // POSIX only: ignore the polite stop and keep writing, then emit a result.
      process.on('SIGTERM', () => {
        clearInterval(t);
        let k = 0;
        const late = setInterval(() => {
          process.stdout.write(`LATE-OUTPUT ${k++}\n`);
          if (k >= 10) {
            clearInterval(late);
            reply('late result that must be rejected');
          }
        }, 20);
      });
      setTimeout(() => process.exit(0), SAFETY_LIFETIME_MS);
      return;
    }
    default:
      process.stderr.write(`fake-provider: unknown scenario\n`);
      process.exitCode = 64;
  }
}

await main();
