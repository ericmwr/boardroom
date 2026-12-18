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
  for (const k of ['pid-file', 'middle-lifetime', 'format', 'lifetime']) {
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
