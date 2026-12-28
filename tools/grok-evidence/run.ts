/**
 * Read-only report on the last live Grok attempt (Assignment 013C, A-056-01, A-056-02).
 *
 *   npm run grok:evidence
 *
 * One run answers everything that is open about it: whether the programs and the
 * dedicated Grok folder pass the launch rules, what the new entries of that
 * folder are, when they appeared relative to the start of Grok, whether a
 * conversation was saved, and what Grok's own log files say in general terms.
 *
 * It starts no program, contacts nothing, writes nothing and changes nothing. It
 * never opens sign-in files, saved conversations, settings or databases, and
 * never shows a path, an account, an identifier or text from a file: names come
 * from fixed lists, log lines only through masking.ts.
 *
 * Exit codes: 0 = report complete. 1 = usage error. 3 = nothing to report on.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROK_CHECKED } from '../../src/live/grok-home-entries.ts';
import { classifyHomeEntry, homeConfigProblem } from '../../src/live/home-config.ts';
import { programPartsProblem, type ReviewedParts } from '../../src/live/program-parts.ts';
import { sourceFingerprint } from '../diagnostics/source-info.ts';
import { errorSigns } from '../../src/m0/output-signs.ts';
import { lineTime, logText, mask, TROUBLE } from './masking.ts';
import { transportSeen } from './transport.ts';

export interface GrokEvidenceDeps {
  env: Readonly<Record<string, string | undefined>>;
  /** Test only: synthetic programs. */
  reviewed?: Readonly<Record<string, ReviewedParts>>;
}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NEW_ENTRIES = ['agent_id', 'ai-tracking', 'installed-plugins', 'managed-skills', 'worktrees.db'] as const;
/** Names inside the new folders that may be shown; every other name is only counted. */
const SHOWN: ReadonlySet<string> = new Set(['registry.json', 'registry.lock', 'ai-code-tracking.db', 'ai-code-tracking.db-journal', 'ai-code-tracking.db-wal', 'ai-code-tracking.db-shm', 'goal', 'loop', 'SKILL.md', '.sync-manifest.json']);
/** Folders in which Grok keeps log files, and what a log file is called. Anything that could hold a conversation or a sign-in is left closed. */
const LOG_FOLDERS = ['logs', 'agent-host', 'daemon', 'debug', 'crash'];
const LOG_FILE = /\.(?:log|jsonl)(?:\.\d{1,3})?$/i;
const NOT_A_LOG = /session|history|prompt|message|chat|conversation|transcript|update|auth|token|cred|sign|cookie/i;
const MAX_LOG_BYTES = 8 * 1024 * 1024;
const MAX_LOG_FILES = 12;
const MAX_ENTRIES = 3000;
const MAX_KINDS = 45;
/** Boardroom's own codes in its attempt record; any other value is shown as 'other'. */
const OUTCOMES: ReadonlySet<string> = new Set(['none', 'success', 'refusal', 'invalid_output', 'timed_out', 'cancelled', 'login_required', 'quota_reached', 'unavailable', 'unsupported', 'interrupted', 'unknown_failure', 'blocked_isolation']);
const STEPS: ReadonlySet<string> = new Set([
  'reserve', 'dispatch', 'spawn', 'identity', 'containment', 'close', 'accept', 'interrupted', 'unresolved', 'resolved', 'acknowledged', 'eligibility', 'integrity-ack', 'workdir', 'workdir-ack', 'workdir-intent', 'workdir-verified',
  'workdir-integrity', 'workdir-cleanup', 'workdir-cleanup-deferred', 'workdir-final', 'workdir-quarantined', 'workdir-removed',
]);

interface Seen {
  rel: string[];
  file: boolean;
  size: number;
  born: number;
  changed: number;
}

/** Everything below `dir`, never through a link. Metadata only. */
function walk(dir: string, depth: number, rel: string[] = [], out: Seen[] = []): Seen[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.lstatSync(dir).isDirectory() ? fs.readdirSync(dir, { withFileTypes: true }) : [];
  } catch {
    return out;
  }
  for (const e of entries) {
    if (out.length >= MAX_ENTRIES) return out;
    const p = path.join(dir, e.name);
    try {
      const st = fs.lstatSync(p);
      if (!st.isFile() && !st.isDirectory()) continue;
      out.push({ rel: [...rel, e.name], file: st.isFile(), size: st.size, born: st.birthtimeMs, changed: st.mtimeMs });
      if (st.isDirectory() && depth > 1) walk(p, depth - 1, [...rel, e.name], out);
    } catch {
      // gone or unreadable: not reported
    }
  }
  return out;
}

interface Attempt {
  used: Record<'claude' | 'codex' | 'grok', number>;
  startedAt: number;
  exactStart: boolean;
  outcome: string;
  steps: string[];
}

/** The last started Grok attempt, from Boardroom's own attempt journal. */
function lastAttempt(file: string): Attempt | null {
  let lines: Record<string, unknown>[];
  try {
    lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>);
  } catch {
    return null;
  }
  const provider = new Map<unknown, unknown>();
  const reserved = new Map<unknown, { run: unknown; at: number }>();
  const used = { claude: 0, codex: 0, grok: 0 };
  let id: unknown = null;
  for (const l of lines) {
    if (l.e === 'run') provider.set(l.runId, l.provider ?? 'claude');
    if (l.e === 'reserve') reserved.set(l.attemptId, { run: l.runId, at: Date.parse(String(l.at)) });
    if (l.e === 'dispatch') {
      const p = provider.get(reserved.get(l.attemptId)?.run);
      if (p === 'claude' || p === 'codex' || p === 'grok') used[p]++;
      if (p === 'grok') id = l.attemptId;
    }
  }
  if (id === null) return null;
  const mine = lines.filter((l) => l.attemptId === id);
  // Windows FILETIME: 100-nanosecond steps since 1601.
  const created = String(mine.find((l) => l.e === 'containment')?.providerCreated ?? '');
  const exact = /^\d{17,19}$/.test(created);
  const outcome = String(mine.find((l) => l.e === 'close')?.outcome ?? 'none');
  return {
    used, exactStart: exact, startedAt: exact ? Number(BigInt(created) / 10_000n - 11_644_473_600_000n) : reserved.get(id)!.at,
    outcome: OUTCOMES.has(outcome) ? outcome : 'other', steps: [...new Set(mine.map((l) => (STEPS.has(String(l.e)) ? String(l.e) : 'other')))],
  };
}

/** The end of a log file as text; only its last part when it is large. */
function tail(file: string, size: number): string {
  const fd = fs.openSync(file, 'r');
  try {
    const n = Math.min(size, MAX_LOG_BYTES);
    const b = Buffer.alloc(n);
    return b.toString('utf8', 0, fs.readSync(fd, b, 0, n, size - n));
  } finally {
    fs.closeSync(fd);
  }
}

export function grokEvidence(d: GrokEvidenceDeps): { code: 0 | 3; lines: string[] } {
  const profile = d.env.USERPROFILE;
  const local = d.env.LOCALAPPDATA;
  if (!profile || !local || !path.isAbsolute(profile) || !path.isAbsolute(local)) return { code: 3, lines: ['RESULT: NOTHING TO REPORT. The Windows folders of this user are not known here.'] };
  const home = path.join(local, 'Boardroom', 'providers', 'grok');
  const a = lastAttempt(path.join(local, 'Boardroom', 'state', 'attempts.jsonl'));
  if (a === null) return { code: 3, lines: ['RESULT: NOTHING TO REPORT. The attempt record is missing or unreadable, or holds no started Grok attempt.'] };
  let names: string[];
  try {
    names = fs.readdirSync(home).sort();
  } catch {
    return { code: 3, lines: ['RESULT: NOTHING TO REPORT. The dedicated Grok folder could not be listed.'] };
  }
  const at = (ms: number): string => {
    const s = (ms - a.startedAt) / 1000;
    return s < -300 ? 'before' : s > 3600 ? 'later' : `${s < 0 ? '' : '+'}${s.toFixed(1)}s`;
  };
  const out: string[] = [`SOURCE ${sourceFingerprint(REPO_ROOT).fingerprint}`];

  out.push('1. ATTEMPT');
  out.push(`   outcome ${a.outcome}; steps ${a.steps.join(', ')}`);
  out.push(`   live calls used: Claude ${a.used.claude}, Codex ${a.used.codex}, Grok ${a.used.grok}`);
  out.push(`   times below count from ${a.exactStart ? 'the start of the Grok process' : 'the reservation of the attempt'}`);

  let sha = '';
  try {
    sha = createHash('sha256').update(fs.readFileSync(path.join(profile, '.grok', 'bin', 'grok.exe'))).digest('hex');
  } catch {
    // reported as an unknown program
  }
  const cfg = homeConfigProblem(home, 'grok');
  out.push('2. LAUNCH RULES (nothing is authorized by this)');
  out.push(`   programs: ${programPartsProblem('grok', sha, home, d.reviewed) ?? 'all as reviewed'}`);
  out.push(`   Grok folder: ${cfg.problem ?? 'accepted'} (${cfg.providerManaged} known entries of ${names.length})`);

  out.push('3. NEW ENTRIES');
  for (const n of NEW_ENTRIES) {
    if (!names.includes(n)) {
      out.push(`   ${n}: not there`);
      continue;
    }
    const p = path.join(home, n);
    const st = fs.lstatSync(p);
    const verdict = GROK_CHECKED.get(n)!(p) ?? 'reviewed form';
    out.push(`   ${n}: ${st.isDirectory() ? 'folder' : st.isFile() ? `file, ${st.size} bytes` : 'link or other'}; created ${at(st.birthtimeMs)}, changed ${at(st.mtimeMs)}; ${verdict}`);
    let hidden = 0;
    for (const e of st.isDirectory() ? walk(p, 3) : []) {
      if (e.rel.every((x) => SHOWN.has(x))) out.push(`      ${e.rel.join(' > ')}: ${e.file ? `${e.size} bytes` : 'folder'}; created ${at(e.born)}, changed ${at(e.changed)}`);
      else hidden++;
    }
    if (hidden > 0) out.push(`      and ${hidden} more with other names`);
  }
  const others = names.filter((n) => classifyHomeEntry(n, 'grok') === 'unknown').length;
  const config = names.filter((n) => classifyHomeEntry(n, 'grok') === 'configuration').length;
  out.push(`   not covered by any rule: ${others} unknown, ${config} configuration`);

  out.push('4. SAVED CONVERSATIONS (counted, never opened)');
  const saved = walk(path.join(home, 'sessions'), 4).filter((e) => e.file && e.changed >= a.startedAt - 5_000);
  out.push(saved.length === 0 ? '   nothing was written since the attempt began' : `   ${saved.length} file(s), ${saved.reduce((n, e) => n + e.size, 0)} bytes; first written ${at(Math.min(...saved.map((e) => e.born)))}, last changed ${at(Math.max(...saved.map((e) => e.changed)))}`);

  out.push('5. GROK\'S LOG FILES (words of a fixed list; "…" is anything else, {} the kind of trouble)');
  const logs = LOG_FOLDERS.flatMap((f) => walk(path.join(home, f), 5, [f]))
    .filter((e) => e.file && LOG_FILE.test(e.rel.at(-1)!) && !e.rel.slice(1).some((x) => NOT_A_LOG.test(x)) && e.changed >= a.startedAt - 60_000)
    .sort((x, y) => y.changed - x.changed);
  if (logs.length === 0) out.push('   no log file was written since the attempt began');
  if (logs.length > MAX_LOG_FILES) out.push(`   ${logs.length} files; the ${MAX_LOG_FILES} newest are read`);
  type Count = { n: number; first: number | null; last: number | null };
  const kinds = new Map<string, Count>();
  const signs = new Map<string, Count>();
  const transports = new Map<string, Count>();
  const count = (m: Map<string, Count>, key: string, t: number | null): void => {
    const k = m.get(key) ?? { n: 0, first: t, last: t };
    k.n++;
    k.first ??= t;
    k.last = t ?? k.last;
    m.set(key, k);
  };
  for (const [i, e] of logs.slice(0, MAX_LOG_FILES).entries()) {
    let text: string;
    try {
      text = tail(path.join(home, ...e.rel), e.size);
    } catch {
      out.push(`   file ${i + 1} in ${e.rel[0]}: could not be read`);
      continue;
    }
    let lines = 0;
    let trouble = 0;
    let first: number | null = null;
    let last: number | null = null;
    for (const line of text.split('\n')) {
      if (line === '' || line.includes('[agent-messages]')) continue;
      const t = lineTime(line);
      if (t !== null && t < a.startedAt - 5_000) continue;
      lines++;
      if (t !== null) {
        first ??= t;
        last = t;
      }
      const said = logText(line);
      const via = transportSeen(said);
      if (via !== null) count(transports, via, t);
      const known = /\[(?:managed-skills|rpc|sessions|agent-host-daemon|agent-store|agent-harness|host-server-client|ai-code-tracking)\]/.exec(said);
      if (known === null && !TROUBLE.test(said)) continue;
      trouble++;
      for (const s of errorSigns(said)) count(signs, s, t);
      const m = known === null ? mask(said) : mask(said.slice(said.indexOf(known[0]) + known[0].length), 1);
      if (m === null) continue;
      const kind = known === null ? m : `${known[0]} ${m}`;
      count(kinds, kind, t);
    }
    out.push(`   file ${i + 1} in ${e.rel[0]}: ${e.size} bytes, changed ${at(e.changed)}; ${lines} line(s)${first === null || last === null ? ' without times' : ` from ${at(first)} to ${at(last)}`}, ${trouble} of interest`);
  }
  const when = (k: Count): string => (k.first === null ? '' : `${at(k.first)}${k.last !== null && k.last !== k.first ? ` to ${at(k.last)}` : ''} `);
  const sorted = [...kinds].sort(([, x], [, y]) => (x.first ?? Infinity) - (y.first ?? Infinity) || y.n - x.n);
  for (const [kind, k] of sorted.slice(0, MAX_KINDS)) out.push(`   ${k.n}x ${when(k)}${kind}`);
  if (sorted.length > MAX_KINDS) out.push(`   and ${sorted.length - MAX_KINDS} further kinds of line`);

  if (signs.size > 0) out.push(`   by kind: ${[...signs].map(([s, k]) => `${s} ${k.n}x${k.first === null ? '' : ` (${when(k).trim()})`}`).join(', ')}`);

  out.push('6. CONNECTION THE GROK SERVICE REPORTED');
  if (transports.size === 0) out.push('   not reported in the log files, so it is unknown');
  for (const [s, k] of transports) out.push(`   ${k.n}x ${when(k)}${s}`);

  out.push('7. NETWORK SETTINGS OF THIS WINDOW (names only)');
  const proxies = Object.keys(d.env).map((n) => n.toUpperCase()).filter((n) => ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'].includes(n)).sort();
  out.push(`   ${proxies.join(', ') || 'no proxy or certificate setting'}`);
  out.push('RESULT: REPORT COMPLETE. Nothing was started, sent or changed. No question is authorized by this.');
  return { code: 0, lines: out };
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.length > 2) {
    process.stderr.write('grok:evidence takes no options.\n');
    process.exitCode = 1;
  } else {
    const r = grokEvidence({ env: process.env });
    process.stdout.write(`${r.lines.join('\n')}\n`);
    process.exitCode = r.code;
  }
}
