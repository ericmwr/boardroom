/**
 * s39 (Assignment 005B.3F.4A): regressions for native Stage D Run 1
 * (D-20261221T011855Z, Architect-supplied evidence).
 *
 * A-034-01: the native suite's probe adapter (native-env.ts runProbe)
 * passed only the directory expectations to parseProbeOutput, so a file
 * access list that S3-W02 requested (fileAcl) was refused as unexpected and
 * contract C read UNCERTAIN. Reproduced here with realistic probe output
 * (numeric descriptor view), then the corrected adapter, the parser's
 * protections, alignment across nodes and every call site.
 *
 * F-3F4A-1: the file is judged by the file rule (inherited entries on a
 * non-container carry ID only); the folder rule of contract C needs OICI and
 * could never be MET on a file.
 *
 * W30 observation: the helper's documented not-authorized answer (exit 3)
 * to input closed without go was left unread, so the stream check reported
 * unexpected-output; the adapter now reads and classifies it.
 *
 * Synthetic SIDs and synthetic paths only; nothing here starts a process,
 * touches the file system outside reading repository sources, or runs the
 * native suite.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildProbeTree, type ProbeNode } from '../../src/readiness/fs-guard.ts';
import { parseProbeOutput, PROBE_INPUT_VARIABLE, type ProcessRunResult } from '../../src/readiness/metadata-probe.ts';
import { evaluateInheritedContract } from '../../src/readiness/sddl.ts';
import type { HelperLauncher, HelperSession, ReadLine } from '../../src/workroot/helper-protocol.ts';
import { evaluateInheritedFile } from '../native-s3/support/file-inheritance.ts';
import { NOT_AUTHORIZED_REASONS, parseNotAuthorizedLine, runHelperDirect, runProbe } from '../native-s3/support/native-env.ts';
import { describeProbeEntry, parseNativeProbeSection, probeExpectations, readProbeEntry } from '../native-s3/support/probe-entry.ts';
import { viewOf, wirePath } from '../readiness/descriptor-view.ts';
import { toRepoPath } from './support/repo-paths.ts';
import { readSourceText } from './support/source-text.ts';

const REPO = path.resolve(import.meta.dirname, '..', '..');

/**
 * A-035-01 (005B.3F.4B.1): the repository-relative path of a walked file, in
 * the one '/'-separated form that the membership literals use, whichever path
 * semantics (`path.win32` or `path.posix`) produced it. `path.relative` alone
 * gives host separators, so the literals never matched on Windows.
 */
const repoRelative = (api: path.PlatformPath, repo: string, f: string): string => toRepoPath(api.relative(repo, f));
const USER = 'S-1-5-21-1000000001-1000000002-1000000003-1001';
const OTHER = 'S-1-5-21-1000000001-1000000002-1000000003-1002';
const TOKEN = { userSid: USER, groupSids: ['S-1-5-32-545', 'S-1-5-11', 'S-1-1-0'], elevated: false };
const ctx = { token: TOKEN };

/** attempts\ inherits from the contract A fixture: three OICI ID entries (contract B shape). */
const ATTEMPTS = `O:${USER}G:${USER}D:AI(A;OICIID;FA;;;${USER})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)`;
/** The file inside attempts\: the same three entries as effective entries (ID only). */
const FILE = `O:${USER}G:${USER}D:AI(A;ID;FA;;;${USER})(A;ID;FA;;;SY)(A;ID;FA;;;BA)`;

const BASE = 'C:\\Sim\\Local\\br-s3-AAAAAAAAAAAAAAAAAAAAAAAA\\b-BBBBBBBBBBBBBBBBBBBBBBBB';
const FILE_PATH = `${BASE}\\w02\\attempts\\usability-check.txt`;
const ATTEMPTS_PATH = `${BASE}\\w02\\attempts`;

/** The W02 file request exactly as sddlOf(…, true) builds it. */
const fileNodes = (): ProbeNode[] => buildProbeTree([{ path: FILE_PATH, api: path.win32, caseInsensitive: true, acl: 'none', fileAcl: true }]);
const dirEntry = { attributes: 0x10, sddl: null, descriptor: null, error: null };
const section = (paths: unknown[]): unknown => ({ token: TOKEN, volume: { driveType: 'Fixed', driveFormat: 'NTFS' }, paths });
const stdoutOf = (paths: unknown[]): string => JSON.stringify({ files: [], system: null, security: section(paths) });
/** Realistic W02 file output: every folder without a list, the file with its list and numeric view. */
const w02FileOutput = (nodes: ProbeNode[]): string => stdoutOf(nodes.map((n, i) => (i === nodes.length - 1 ? wirePath(0x20, FILE) : dirEntry)));

const runnerReturning = (stdout: string, seen?: { env?: Record<string, string> }) => async (_e: string, _a: readonly string[], env: Record<string, string>): Promise<ProcessRunResult> => {
  if (seen !== undefined) seen.env = env;
  return { code: 0, stdout, timedOut: false, spawnError: null };
};

// ---------------------------------------------------------------- A-034-01 reproduction and correction

test('s39 A-034-01 reproduction: the pre-fix adapter call (directory expectations only) refuses the requested file list; contract C reads UNCERTAIN', () => {
  const nodes = fileNodes();
  assert.equal(nodes.at(-1)!.fileAcl, true, 'the W02 request asks for the file list');
  const stdout = w02FileOutput(nodes);
  // Exactly the expression native-env.ts used before 005B.3F.4A.
  const before = parseProbeOutput(stdout, 0, nodes.length, nodes.map((n) => n.acl)).security!;
  assert.match(before.error ?? '', /^1 path result\(s\) malformed$/);
  assert.equal(before.paths.at(-1), null);
  const reading = readProbeEntry(before, nodes.length - 1);
  assert.equal(reading.status, 'entry-malformed');
  assert.equal(reading.sddl, null);
  // What W02 then evaluated: the native observation "contract C file UNCERTAIN".
  assert.equal(evaluateInheritedContract('C', reading.sddl, ctx).outcome, 'UNCERTAIN');
  // The production probe's own expression accepts the same output.
  const prod = parseProbeOutput(stdout, 0, nodes.length, nodes.map((n) => n.acl), nodes.map((n) => n.fileAcl === true)).security!;
  assert.equal(prod.error, null);
  assert.equal(prod.paths.at(-1)!.sddl, FILE);
});

test('s39 A-034-01 corrected adapter: runProbe reads a requested file list with the request\'s own expectations', async () => {
  const nodes = fileNodes();
  const seen: { env?: Record<string, string> } = {};
  const sec = await runProbe(nodes, 'C:\\', runnerReturning(w02FileOutput(nodes), seen));
  assert.ok(sec !== null);
  assert.equal(sec.error, null);
  assert.equal(sec.token?.userSid, USER);
  const r = readProbeEntry(sec, nodes.length - 1);
  assert.equal(r.status, 'acl-read');
  assert.equal(r.sddl, FILE);
  assert.equal(r.attributes, 0x20);
  // The request the script received asked for the file list at the same index.
  const req = JSON.parse(seen.env![PROBE_INPUT_VARIABLE]!) as { security: { nodes: { fileAcl?: boolean }[] } };
  assert.deepEqual(req.security.nodes.map((n) => n.fileAcl === true), nodes.map((n) => n.fileAcl === true));
  // The parsed list now reaches the file rule.
  assert.equal(evaluateInheritedFile(r.sddl, ctx).outcome, 'MET');
});

test('s39 A-034-01 runProbe: a failed or silent probe is a probe failure, never an access-list result', async () => {
  const nodes = fileNodes();
  const failing = async (): Promise<ProcessRunResult> => ({ code: 1, stdout: '', timedOut: false, spawnError: null });
  assert.equal(await runProbe(nodes, 'C:\\', failing), null);
  assert.equal(readProbeEntry(null, 0).status, 'probe-failed');
  assert.equal(readProbeEntry(await runProbe(nodes, 'C:\\', runnerReturning('not json')), nodes.length - 1).status, 'probe-failed');
  assert.equal(readProbeEntry(await runProbe(nodes, 'C:\\', runnerReturning(JSON.stringify({ files: [], system: null }))), nodes.length - 1).status, 'probe-failed');
});

test('s39 requested file list missing: refused, and named as a probe result problem', () => {
  const nodes = fileNodes();
  const missing = stdoutOf(nodes.map((_n, i) => (i === nodes.length - 1 ? { attributes: 0x20, sddl: null, descriptor: null, error: null } : dirEntry)));
  const sec = parseNativeProbeSection(missing, nodes)!;
  assert.match(sec.error ?? '', /1 path result\(s\) malformed/);
  const r = readProbeEntry(sec, nodes.length - 1);
  assert.equal(r.status, 'entry-malformed');
  assert.equal(describeProbeEntry(r), 'entry-malformed; section: 1 path result(s) malformed');
  // The probe's own read failure for a requested list is accepted as an entry error, never as a list.
  const unavailable = stdoutOf(nodes.map((_n, i) => (i === nodes.length - 1 ? { attributes: 0x20, sddl: null, descriptor: null, error: 'acl-unavailable' } : dirEntry)));
  const u = readProbeEntry(parseNativeProbeSection(unavailable, nodes), nodes.length - 1);
  assert.equal(u.status, 'entry-error');
  assert.equal(describeProbeEntry(u), 'entry-error (acl-unavailable)');
});

test('s39 unrequested file list: refused (no file list without fileAcl, and acl-unavailable only when requested)', () => {
  const nodes = buildProbeTree([{ path: FILE_PATH, api: path.win32, caseInsensitive: true, acl: 'none' }]);
  assert.equal(nodes.at(-1)!.fileAcl, undefined);
  const withList = stdoutOf(nodes.map((_n, i) => (i === nodes.length - 1 ? wirePath(0x20, FILE) : dirEntry)));
  assert.equal(readProbeEntry(parseNativeProbeSection(withList, nodes), nodes.length - 1).status, 'entry-malformed');
  const unavailable = stdoutOf(nodes.map((_n, i) => (i === nodes.length - 1 ? { attributes: 0x20, sddl: null, descriptor: null, error: 'acl-unavailable' } : dirEntry)));
  assert.equal(readProbeEntry(parseNativeProbeSection(unavailable, nodes), nodes.length - 1).status, 'entry-malformed');
  const plain = stdoutOf(nodes.map((_n, i) => (i === nodes.length - 1 ? { attributes: 0x20, sddl: null, descriptor: null, error: null } : dirEntry)));
  const p = parseNativeProbeSection(plain, nodes)!;
  assert.equal(p.error, null);
  assert.equal(readProbeEntry(p, nodes.length - 1).status, 'no-acl');
});

test('s39 directory lists: read exactly when requested, unchanged by the file expectations', () => {
  const nodes = buildProbeTree([{ path: ATTEMPTS_PATH, api: path.win32, caseInsensitive: true, acl: 'leaf' }]);
  assert.equal(nodes.at(-1)!.acl, true);
  const good = stdoutOf(nodes.map((_n, i) => (i === nodes.length - 1 ? wirePath(0x10, ATTEMPTS) : dirEntry)));
  const r = readProbeEntry(parseNativeProbeSection(good, nodes), nodes.length - 1);
  assert.equal(r.status, 'acl-read');
  assert.equal(evaluateInheritedContract('B', r.sddl, ctx).outcome, 'MET');
  // Requested but absent; not requested but present: both refused.
  const absent = stdoutOf(nodes.map(() => dirEntry));
  assert.equal(readProbeEntry(parseNativeProbeSection(absent, nodes), nodes.length - 1).status, 'entry-malformed');
  const unrequested = stdoutOf(nodes.map(() => wirePath(0x10, ATTEMPTS)));
  const u = parseNativeProbeSection(unrequested, nodes)!;
  assert.match(u.error ?? '', new RegExp(`^${nodes.length - 1} path result\\(s\\) malformed$`), 'every ancestor that did not ask for a list is refused');
  // A file expectation never makes a directory's list acceptable, nor the reverse.
  const forced = nodes.map((n) => ({ ...n, fileAcl: true }));
  assert.match(parseNativeProbeSection(unrequested, forced)!.error ?? '', /malformed/);
});

test('s39 mixed directory and file requests in one tree: both lists read; probeExpectations index-aligned', () => {
  const nodes = buildProbeTree([
    { path: ATTEMPTS_PATH, api: path.win32, caseInsensitive: true, acl: 'leaf' },
    { path: FILE_PATH, api: path.win32, caseInsensitive: true, acl: 'none', fileAcl: true },
  ]);
  const iDir = nodes.findIndex((n) => n.path === ATTEMPTS_PATH);
  const iFile = nodes.findIndex((n) => n.path === FILE_PATH);
  assert.ok(iDir >= 0 && iFile >= 0 && iDir < iFile);
  const e = probeExpectations(nodes);
  assert.deepEqual(e.acl, nodes.map((n) => n.acl));
  assert.deepEqual(e.fileAcl, nodes.map((_n, i) => i === iFile));
  assert.equal(e.acl[iDir], true);
  const out = stdoutOf(nodes.map((_n, i) => (i === iDir ? wirePath(0x10, ATTEMPTS) : i === iFile ? wirePath(0x20, FILE) : dirEntry)));
  const sec = parseNativeProbeSection(out, nodes)!;
  assert.equal(sec.error, null);
  assert.equal(readProbeEntry(sec, iDir).sddl, ATTEMPTS);
  assert.equal(readProbeEntry(sec, iFile).sddl, FILE);
  // The pre-fix expression refuses only the file entry of the mixed request.
  const before = parseProbeOutput(out, 0, nodes.length, nodes.map((n) => n.acl)).security!;
  assert.equal(before.paths[iDir]!.sddl, ATTEMPTS);
  assert.equal(before.paths[iFile], null);
});

test('s39 alignment across several nodes: lists shifted to the wrong index or a wrong count are refused', () => {
  const second = `${BASE}\\w09u\\attempts\\f.txt`;
  const nodes = buildProbeTree([
    { path: FILE_PATH, api: path.win32, caseInsensitive: true, acl: 'none', fileAcl: true },
    { path: second, api: path.win32, caseInsensitive: true, acl: 'none', fileAcl: true },
  ]);
  const files = nodes.map((n, i) => (n.fileAcl === true ? i : -1)).filter((i) => i >= 0);
  assert.equal(files.length, 2);
  const right = stdoutOf(nodes.map((n) => (n.fileAcl === true ? wirePath(0x20, FILE) : dirEntry)));
  const ok = parseNativeProbeSection(right, nodes)!;
  assert.equal(ok.error, null);
  for (const i of files) assert.equal(readProbeEntry(ok, i).status, 'acl-read');
  // Shifted by one: every list lands on a folder that did not ask for one.
  const shifted = stdoutOf(nodes.map((_n, i) => (nodes[i + 1]?.fileAcl === true ? wirePath(0x20, FILE) : dirEntry)));
  const s = parseNativeProbeSection(shifted, nodes)!;
  assert.match(s.error ?? '', /malformed/);
  for (const i of files) assert.notEqual(readProbeEntry(s, i).status, 'acl-read');
  // One entry short.
  const short = JSON.stringify({ files: [], system: null, security: section(nodes.slice(1).map((n) => (n.fileAcl === true ? wirePath(0x20, FILE) : dirEntry))) });
  const sh = parseNativeProbeSection(short, nodes)!;
  assert.match(sh.error ?? '', /wrong count/);
  assert.equal(readProbeEntry(sh, files[0]!).status, 'entry-malformed');
  assert.equal(readProbeEntry(sh, nodes.length).status, 'section-incomplete');
});

test('s39 reparse points and malformed output stay refused under the corrected adapter', () => {
  const nodes = fileNodes();
  const last = nodes.length - 1;
  const at = (entry: unknown): string => stdoutOf(nodes.map((_n, i) => (i === last ? entry : dirEntry)));
  // A reparse-point file: reported as such, never with a list.
  const rp = readProbeEntry(parseNativeProbeSection(at({ attributes: 0x420, sddl: null, descriptor: null, error: 'reparse-point' }), nodes), last);
  assert.equal(rp.status, 'entry-error');
  assert.equal(rp.error, 'reparse-point');
  assert.equal(readProbeEntry(parseNativeProbeSection(at(wirePath(0x420, FILE)), nodes), last).status, 'entry-malformed', 'a reparse point carrying a list');
  assert.equal(readProbeEntry(parseNativeProbeSection(at({ attributes: 0x20, sddl: null, descriptor: null, error: 'reparse-point' }), nodes), last).status, 'entry-malformed', 'reparse error without the attribute');
  // Numeric view of a different descriptor, a view without text, unknown keys.
  assert.equal(readProbeEntry(parseNativeProbeSection(at({ attributes: 0x20, sddl: FILE, descriptor: viewOf(FILE.replace(`;;;${USER})`, `;;;${OTHER})`)), error: null }), nodes), last).status, 'entry-malformed');
  assert.equal(readProbeEntry(parseNativeProbeSection(at({ attributes: 0x20, sddl: null, descriptor: viewOf(FILE), error: null }), nodes), last).status, 'entry-malformed');
  assert.equal(readProbeEntry(parseNativeProbeSection(at({ ...wirePath(0x20, FILE), extra: 1 }), nodes), last).status, 'entry-malformed');
  // Truncated output and a missing security section.
  const whole = w02FileOutput(nodes);
  assert.equal(parseNativeProbeSection(whole.slice(0, whole.length - 20), nodes), null);
  assert.equal(parseNativeProbeSection(JSON.stringify({ files: [], system: null }), nodes), null);
});

test('s39 every probe parse in the repository passes the file expectations with the directory expectations', () => {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
  const files = ['src', 'tools', 'test'].flatMap((d) => walk(path.join(REPO, d))).filter((f) => f.endsWith('.ts') && !f.endsWith('s39-review-034.test.ts'));
  const sites: string[] = [];
  for (const f of files) {
    const text = readSourceText(f);
    for (const line of text.split('\n')) {
      if (!/\bparseProbeOutput\(/.test(line) || /export function parseProbeOutput/.test(line)) continue;
      // A call that hands per-node directory expectations must hand the per-node file expectations too.
      if (/\.map\(\(?n\)? => n\.acl\)/.test(line)) {
        sites.push(repoRelative(path, REPO, f));
        assert.match(line, /\.map\(\(?n\)? => n\.fileAcl === true\)/, `${repoRelative(path, REPO, f)}: directory expectations without file expectations`);
      }
    }
  }
  // Every recorded site is in the '/' form the literals below use (A-035-01).
  for (const s of sites) assert.doesNotMatch(s, /\\/, s);
  assert.ok(sites.includes('src/readiness/metadata-probe.ts'));
  assert.ok(sites.includes('test/native-s3/support/probe-entry.ts') === false, 'probe-entry passes the arrays through probeExpectations');
  assert.ok(sites.includes('test/readiness/r30-native-work-root.test.ts'));
  // The native suite parses probe output only through parseNativeProbeSection.
  const native = files.filter((x) => repoRelative(path, REPO, x).includes('/native-s3/'));
  assert.ok(native.some((f) => repoRelative(path, REPO, f) === 'test/native-s3/support/probe-entry.ts'), 'the native suite files are found');
  for (const f of native) {
    const text = readSourceText(f);
    if (repoRelative(path, REPO, f).endsWith('/probe-entry.ts')) assert.equal(text.match(/parseProbeOutput\(stdout, 0, nodes\.length, e\.acl, e\.fileAcl\)/g)?.length, 1);
    else assert.doesNotMatch(text, /\bparseProbeOutput\(|\bparseSecuritySection\(/, repoRelative(path, REPO, f));
  }
  // And the stage D cases judge files only by the file rule, never by the folder rule.
  const d = readSourceText(path.join(REPO, 'test', 'native-s3', 'cases', 'stage-d-helper.ts'));
  assert.doesNotMatch(d, /evaluateInheritedContract\('C'/);
  assert.equal(d.match(/evaluateInheritedFile\(fileProbe\.sddl, \{ token \}\)/g)?.length, 2, 'S3-W02 and S3-W09');
});

test('s39 A-035-01: site paths compare in one form under Windows and POSIX path semantics; the pre-fix form fails under Windows semantics', () => {
  const pushed = ['src/readiness/metadata-probe.ts', 'test/readiness/r30-native-work-root.test.ts'];
  const notPushed = 'test/native-s3/support/probe-entry.ts';
  const all = [...pushed, notPushed];
  for (const [name, api, repo] of [
    ['win32', path.win32, 'C:\\Users\\dev\\boardroom'],
    ['posix', path.posix, '/home/dev/boardroom'],
  ] as const) {
    const abs = (rel: string): string => api.join(repo, ...rel.split('/'));
    // The corrected form: exactly the literals, under either semantics.
    assert.deepEqual(all.map((r) => repoRelative(api, repo, abs(r))), all, name);
    const sites = pushed.map((r) => repoRelative(api, repo, abs(r)));
    for (const r of pushed) assert.ok(sites.includes(r), `${name}: positive membership ${r}`);
    assert.ok(sites.includes(notPushed) === false, `${name}: negative membership`);
    // The negative check is effective: a site that were recorded would be seen.
    assert.ok([...sites, repoRelative(api, repo, abs(notPushed))].includes(notPushed), `${name}: negative check can fail`);
    // The native-suite filter and the probe-entry selection agree with the host-separator form they replace.
    const nativeRel = all.map(abs).filter((f) => repoRelative(api, repo, f).includes('/native-s3/'));
    assert.deepEqual(nativeRel, all.map(abs).filter((f) => f.includes(`${api.sep}native-s3${api.sep}`)), `${name}: native filter`);
    assert.deepEqual(nativeRel.filter((f) => repoRelative(api, repo, f).endsWith('/probe-entry.ts')), [abs(notPushed)], `${name}: probe-entry selection`);
    // The pre-fix expression (api.relative alone).
    const before = pushed.map((r) => api.relative(repo, abs(r)));
    if (name === 'posix') {
      assert.deepEqual(before, pushed, 'POSIX semantics hid the defect');
    } else {
      assert.deepEqual(before, ['src\\readiness\\metadata-probe.ts', 'test\\readiness\\r30-native-work-root.test.ts']);
      // Exactly the native C1 failure (s39 line 243): the positive membership check fails.
      assert.equal(before.includes('src/readiness/metadata-probe.ts'), false);
      assert.equal(before.includes('test/readiness/r30-native-work-root.test.ts'), false);
      // And the negative check could never fail: a recorded probe-entry site was invisible to it.
      assert.equal([...before, api.relative(repo, abs(notPushed))].includes(notPushed), false);
    }
  }
  // Mixed or doubled separators still give the one form; no backslash survives.
  assert.equal(toRepoPath('src\\readiness/metadata-probe.ts'), 'src/readiness/metadata-probe.ts');
  assert.equal(toRepoPath('.\\test\\\\native-s3\\support\\probe-entry.ts'), notPushed);
});

// ---------------------------------------------------------------- F-3F4A-1: the file rule

test('s39 F-3F4A-1: a file\'s inherited entries (ID only) meet the file rule; the folder rule can never be met on a file', () => {
  assert.equal(evaluateInheritedFile(FILE, ctx).outcome, 'MET');
  const folderRule = evaluateInheritedContract('C', FILE, ctx);
  assert.equal(folderRule.outcome, 'NOT_MET');
  assert.ok(folderRule.findings.some((f) => /not exactly Full control with OICI/.test(f)));
  // Entry order does not matter.
  assert.equal(evaluateInheritedFile(`O:${USER}G:${USER}D:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;FA;;;${USER})`, ctx).outcome, 'MET');
});

test('s39 F-3F4A-1: the file rule is exact (no weakening of the three-entry requirement)', () => {
  const cases: [string, string, RegExp][] = [
    ['OICI kept on a file', FILE.replaceAll('(A;ID;', '(A;OICIID;'), /flags ID only/],
    ['extra Users entry', `${FILE}(A;ID;FR;;;BU)`, /G6/],
    ['extra other account', `${FILE}(A;ID;FA;;;${OTHER})`, /G6: entry for other \(1\)/],
    ['explicit entry', FILE.replace('(A;ID;FA;;;SY)', '(A;;FA;;;SY)'), /explicit/],
    ['protected', FILE.replace('D:AI', 'D:PAI'), /protected/],
    ['SYSTEM missing', FILE.replace('(A;ID;FA;;;SY)', ''), /no entry for SYSTEM/],
    ['duplicate user', `${FILE}(A;ID;FA;;;${USER})`, /more than one entry for current user/],
    ['read only for the user', FILE.replace(`(A;ID;FA;;;${USER})`, `(A;ID;FR;;;${USER})`), /current user/],
    ['owner Administrators', FILE.replace(`O:${USER}`, 'O:BA'), /G7/],
    ['no-propagate flag', FILE.replace('(A;ID;FA;;;BA)', '(A;NPID;FA;;;BA)'), /Administrators/],
  ];
  for (const [what, sddl, finding] of cases) {
    const r = evaluateInheritedFile(sddl, ctx);
    assert.equal(r.outcome, 'NOT_MET', what);
    assert.ok(r.findings.some((f) => finding.test(f)), `${what}: ${r.findings.join(' | ')}`);
  }
  assert.equal(evaluateInheritedFile(`O:${USER}G:${USER}D:NO_ACCESS_CONTROL`, ctx).outcome, 'NOT_MET');
  assert.equal(evaluateInheritedFile(`O:${USER}G:${USER}D:AI`, ctx).outcome, 'NOT_MET');
  for (const [what, sddl, c] of [
    ['deny entry', `${FILE}(D;ID;FA;;;BU)`, ctx],
    ['not read', null, ctx],
    ['unparseable', 'O:XX', ctx],
    ['no DACL', `O:${USER}G:${USER}`, ctx],
    ['elevated token', FILE, { token: { ...TOKEN, elevated: true } }],
    ['no token', FILE, { token: null }],
  ] as const) assert.equal(evaluateInheritedFile(sddl, c).outcome, 'UNCERTAIN', what);
});

test('s39 diagnostics are sanitized: principal classes, fixed codes and counts only', () => {
  const r = evaluateInheritedFile(`${FILE}(A;ID;FA;;;${OTHER})`, ctx);
  const all = JSON.stringify(r);
  assert.doesNotMatch(all, /S-1-|1000000001|Sim|br-s3|usability/);
  assert.ok(r.entries.includes('current user A FA ID'));
  assert.ok(r.entries.includes('other (1) A FA ID'));
  const nodes = fileNodes();
  const before = parseProbeOutput(w02FileOutput(nodes), 0, nodes.length, nodes.map((n) => n.acl)).security!;
  for (const reading of [readProbeEntry(before, nodes.length - 1), readProbeEntry(null, 0), readProbeEntry(parseNativeProbeSection(w02FileOutput(nodes), nodes), nodes.length - 1)]) {
    assert.doesNotMatch(describeProbeEntry(reading), /S-1-|[A-Za-z]:\\|br-s3|Sim|O:|D:/);
  }
});

// ---------------------------------------------------------------- W30: the not-authorized answer

test('s39 W30: the not-authorized line is read strictly', () => {
  for (const r of NOT_AUTHORIZED_REASONS) assert.equal(parseNotAuthorizedLine(`{"protocol":2,"phase":"not-authorized","reason":"${r}"}`), r);
  for (const bad of [
    '{"protocol":1,"phase":"not-authorized","reason":"eof"}',
    '{"protocol":2,"phase":"result","reason":"eof"}',
    '{"protocol":2,"phase":"not-authorized","reason":"other"}',
    '{"protocol":2,"phase":"not-authorized","reason":"eof","x":1}',
    '{"protocol":2,"phase":"not-authorized"}',
    '[2]',
    'not json',
  ]) assert.equal(parseNotAuthorizedLine(bad), null, bad);
});

/** A helper session double: a ready line, then (after input closes) the documented not-authorized line, exit 3. */
function fakeHelper(lines: string[], exitCode: number): { launcher: HelperLauncher; closed: () => boolean } {
  let closed = false;
  const queue = [...lines];
  const session: HelperSession = {
    spawnedPid: 4242,
    readLine: async (): Promise<ReadLine> => {
      const t = queue.shift();
      return t === undefined ? { kind: 'eof' } : { kind: 'line', text: t };
    },
    sendGo: async () => ({ kind: 'failed', detail: 'not expected' }),
    completion: async () => (queue.length > 0 ? { kind: 'violation', detail: 'unexpected-output' } : { kind: 'clean' }),
    closeInput: async () => {
      closed = true;
    },
    waitExit: async () => ({ kind: 'exited', code: exitCode }),
    terminate: async () => {},
  };
  return { launcher: { spawn: async () => session }, closed: () => closed };
}

const READY = '{"protocol":2,"phase":"ready","pid":4242,"creationTime":"133000000000000000","variant":"test","helper":"0.0.0"}';
const NOT_AUTH = '{"protocol":2,"phase":"not-authorized","reason":"eof"}';

test('s39 W30: released without go, the documented answer is read, so the streams complete cleanly', async () => {
  const f = fakeHelper([READY, NOT_AUTH], 3);
  let waited = false;
  const run = await runHelperDirect(f.launcher, null, {
    go: false,
    beforeGo: async () => {
      waited = true;
    },
  });
  assert.ok(waited && f.closed());
  assert.equal(run.exitCode, 3);
  assert.equal(run.notAuthorized, 'eof');
  assert.equal(run.completion, 'clean', 'Stage C Run 1 reported unexpected-output: the line was left unread');
  assert.equal(run.result, null);
  assert.equal(run.violation, null);
  // Left unread (the pre-005B.3F.4A adapter), the same double reports what the native run reported.
  const g = fakeHelper([NOT_AUTH], 3);
  const s = await g.launcher.spawn();
  assert.deepEqual(await s.completion(10), { kind: 'violation', detail: 'unexpected-output' });
  // Anything else is recorded, never accepted as the documented answer.
  assert.equal((await runHelperDirect(fakeHelper([READY, '{"protocol":2,"phase":"result"}'], 3).launcher, null, { go: false })).notAuthorized, 'unrecognized line');
  assert.equal((await runHelperDirect(fakeHelper([READY], 3).launcher, null, { go: false })).notAuthorized, 'no line (eof)');
});
