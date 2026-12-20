/**
 * Assignment 005B.3F.3G (A-032-01, A-032-02): regressions from Windows CI
 * run 1 (GitHub-hosted, elevated; reviewed revision 6fc51e2).
 *
 * A-032-01: three readiness report tests found the fixture user name
 * "tester" in a written report on the hosted runner. Cause: each candidate's
 * `canonical` field (its real path, lower-cased on Windows) was written to
 * the JSON report. A real path is resolved by the file system (8.3 short
 * names expanded, links and junctions followed), so it need not start with
 * any environment root the tokenizer replaces. On the runner the temporary
 * folder is reached through a short-name form (inferred, see the record),
 * so the real path of every fixture differs from its environment form and
 * the user and folder names under it survived. In the cloud the same leak
 * existed but was hidden by the long-base64 redaction, which happened to
 * swallow the POSIX form of the path. Correction: `canonical` is internal
 * and never written (OMITTED_REPORT_KEYS).
 *
 * A-032-02: sanitized classification of a strict-parser rejection, for
 * R30's next hosted observation (no raw SDDL, SID, user name or path).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createEnvView } from '../../src/readiness/env-access.ts';
import { parseSddl } from '../../src/readiness/sddl.ts';
import { OMITTED_REPORT_KEYS, readinessSelfCheck, rootTokenizer, sanitizeReport } from '../../tools/readiness/report.ts';
import { runReadiness } from '../../tools/readiness/run.ts';
import { emulatedProbe, fakeWindows, installFakeClaudeNpm, IS_WINDOWS, makeDirLink, SDDL_A, SDDL_B, SDDL_DEFAULT_INHERITED, SDDL_DRIVE_ROOT, SDDL_HOME, SID, tempDir } from './helpers.ts';
import { classifySddlRejection, describeAcceptedSddl, isRid500Account, principalTokens } from './sddl-diagnostic.ts';

/** The hosted runner's shape (injected observation): environment roots in 8.3 short-name form, real paths in long form. */
const SHORT_TEMP = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp';
const LONG_TEMP_LOWER = 'c:\\users\\runneradmin\\appdata\\local\\temp';
const FIXTURE = 'br-ready-r12-Ab3dEf';
const SHORT_PROFILE = `${SHORT_TEMP}\\${FIXTURE}\\Users\\tester`;

function hostedRunnerCandidate(): { report: Record<string, unknown>; tokenize: (s: string) => string } {
  const env = {
    USERPROFILE: SHORT_PROFILE,
    APPDATA: `${SHORT_PROFILE}\\AppData\\Roaming`,
    LOCALAPPDATA: `${SHORT_PROFILE}\\AppData\\Local`,
  };
  const tokenize = rootTokenizer(createEnvView(env, 'win32'), 'win32');
  const lexical = `${SHORT_PROFILE}\\AppData\\Roaming\\npm\\claude.cmd`;
  const report = {
    candidates: [
      {
        path: lexical,
        canonical: `${LONG_TEMP_LOWER}\\${FIXTURE.toLowerCase()}\\users\\tester\\appdata\\roaming\\npm\\claude.cmd`,
        sha256: 'a'.repeat(64),
        locations: ['PATH entry 1'],
      },
      { path: 'D:\\tools\\other\\claude.exe', canonical: 'd:\\tools\\other\\claude.exe', locations: ['explicit'] },
    ],
  };
  return { report, tokenize };
}

test('R34 A-032-01 injected hosted-runner observation: a real-path field escapes tokenization, so it is never written', () => {
  const { report, tokenize } = hostedRunnerCandidate();
  assert.ok(OMITTED_REPORT_KEYS.has('canonical'));
  // Old behaviour, shown on the value alone: no string sanitization makes the long real path safe,
  // because it starts with no environment root (the tokenizer knows only the short forms).
  const asString = sanitizeReport((report.candidates as { canonical: string }[])[0]!.canonical, tokenize, SHORT_TEMP);
  assert.ok(asString.includes('tester'), 'the real path keeps the fixture user name through tokenization and redaction');
  // New behaviour: the field is not in the report at all.
  const clean = sanitizeReport(report, tokenize, SHORT_TEMP);
  const json = JSON.stringify(clean);
  assert.doesNotMatch(json, /canonical/);
  assert.ok(!json.includes('tester'), 'no user or folder name from a real path');
  assert.ok(!json.includes('runneradmin') && !json.includes('RUNNER~1'), 'no account name in either form');
  // Positive: the lexical path is still reported, tokenized.
  const c = (clean as { candidates: { path: string; locations: string[] }[] }).candidates;
  assert.equal(c[0]!.path, '%APPDATA%\\npm\\claude.cmd');
  assert.deepEqual(c[0]!.locations, ['PATH entry 1']);
  // Negative: a path outside every root is still shown (nothing is blanket-redacted), and the other omissions hold.
  assert.equal(c[1]!.path, 'D:\\tools\\other\\claude.exe');
  assert.doesNotMatch(json, /sha256/);
  assert.deepEqual(readinessSelfCheck([json], []), []);
});

test('R34 A-032-01 end to end: environment roots reached through a link (real path differs) leave no user name and need no masking', async () => {
  // A directory link inside the fixture stands in for the runner's short-name form: the
  // environment names the alias, the file system resolves the real folder.
  const w = fakeWindows('r34-alias');
  const alias = path.join(w.root, 'U');
  makeDirLink(path.join(w.root, 'Users'), alias);
  const viaAlias = (p: string): string => p.replace(path.join(w.root, 'Users'), alias);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(w.env)) env[k] = v.split(';').map(viaAlias).join(';');
  installFakeClaudeNpm(w);
  const out = tempDir('r34-alias-out');
  const lines: string[] = [];
  const io = { stdout: (s: string) => lines.push(s), stderr: (s: string) => lines.push(s) };
  assert.equal(await runReadiness(['--out', out], io, { env, platform: 'win32', homeDir: viaAlias(w.profile), probe: emulatedProbe() }), 0);
  const files = fs.readdirSync(out);
  const md = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.md'))!), 'utf8');
  const json = fs.readFileSync(path.join(out, files.find((f) => f.endsWith('.json'))!), 'utf8');
  // The npm launcher was found through the aliased PATH, so a candidate (with its real path) existed.
  assert.match(md, /%APPDATA%[\\/]npm[\\/]claude\.cmd/);
  for (const text of [md, json, lines.join('')]) {
    assert.ok(!text.includes('tester'), 'no user name from the profile path');
    assert.ok(!text.includes(w.root), 'no absolute fixture path');
    assert.doesNotMatch(text, /canonical/);
    // Before the correction the real path reached the report and only the long-base64
    // pattern hid it on a POSIX host; a report must not depend on that accident.
    assert.doesNotMatch(text, /REDACTED:long-base64/, 'no path needed the secret-pattern redaction');
  }
});

test('R34 hosted-runner evidence: how the temporary folder is named (sanitized booleans only)', (t) => {
  // Information only, for the next hosted run (A-032-01 inference). The workflow preflight cannot
  // show this: .NET's GetTempPath expands 8.3 short names before it is printed. Nothing here is a path.
  const tmp = os.tmpdir();
  let real: string | null = null;
  try {
    real = fs.realpathSync.native(tmp);
  } catch {
    real = null;
  }
  const shortForm = /(^|[\\/])[^\\/]*~\d[^\\/]*/.test(tmp);
  const differs = real === null ? 'unknown' : (IS_WINDOWS ? real.toLowerCase() !== tmp.toLowerCase() : real !== tmp) ? 'yes' : 'no';
  t.diagnostic(`005B.3F.3G temporary folder (Node os.tmpdir): 8.3 short-name component ${shortForm ? 'yes' : 'no'}; real path differs from it ${differs}`);
  assert.equal(typeof shortForm, 'boolean');
});

test('R34 A-032-02 rejection classifier: names the category and only well-known two-letter tokens, never a SID or raw text', () => {
  const user = SID.user;
  const cases: [string, RegExp][] = [
    // The leading hypothesis (not proven): a machine-relative alias such as LA (the built-in Administrator account).
    [`O:LAG:${user}D:AI(A;OICIID;FA;;;SY)`, /^owner: SID alias LA is not resolved by the strict parser$/],
    [`O:BAG:${user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;LA)`, /^entry 2 of 2 \(allow\): SID alias LA is not resolved by the strict parser$/],
    [`O:BAG:DUD:AI(A;OICIID;FA;;;SY)`, /^group: SID alias DU is not resolved by the strict parser$/],
    [`O:BAG:${user}D:AI(A;OICIIDXX;FA;;;SY)`, /^entry 1 of 1 \(allow\): flag XX is not accepted$/],
    [`O:BAG:${user}D:AI(A;OICIID;ZZ;;;SY)`, /^entry 1 of 1 \(allow\): rights token ZZ is not accepted$/],
    [`O:BAG:${user}D:AI(a;OICIID;FA;;;SY)`, /^entry 1 of 1: type not recognized$/],
    [`O:BAG:${user}D:AI(XA;OICIID;FA;;;SY;(Member_of {SID(BA)}))`, /^characters outside the accepted set: braces, spaces$/],
    [`O:BAG:${user}D:AI(A;OICIID;FA;;;SY)S:AI(AU;SA;FA;;;WD)`, /^an audit \(S:\) part is present$/],
    [`O:BAG:${user}D:AI(A;OICIID;FA;;;SY`, /^entry 1: unterminated$/],
    [`O:BAG:${user}D:AI(A;OICIID;FA;;;S-1-5-21-1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17)`, /^entry 1 of 1 \(allow\): numeric SID not accepted \(18 sub-authorities\)$/],
    [`O:BAG:${user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;XYZ;;SY)`, /^entry 2 of 2 \(allow\): object GUID malformed$/],
    [`O:BAG:${user}D:AI(A;OICIID;FA;;SY)`, /^entry 1 of 1: field count 5$/],
    [`O:BAG:${user}D:XY(A;OICIID;FA;;;SY)`, /^text after the parsed descriptor \(DACL\)$/],
  ];
  for (const [sddl, want] of cases) {
    assert.equal(parseSddl(sddl).ok, false, sddl);
    const c = classifySddlRejection(sddl);
    assert.match(c, want, sddl);
    assert.doesNotMatch(c, /S-1-|\d{4,}/, 'never a SID or its numbers');
    assert.ok(!c.includes(user));
  }
  // Every accepted fixture descriptor classifies as accepted and the summary carries no SID.
  for (const sddl of [SDDL_A, SDDL_B, SDDL_DEFAULT_INHERITED, SDDL_DRIVE_ROOT, SDDL_HOME]) {
    assert.equal(parseSddl(sddl).ok, true);
    assert.equal(classifySddlRejection(sddl), 'accepted');
    const d = describeAcceptedSddl(sddl, user);
    assert.doesNotMatch(d, /S-1-|\d{4,}/);
  }
  assert.equal(describeAcceptedSddl(SDDL_HOME, user), 'owner current user; group current user; DACL auto-inherited; 3 entries: allow SY inherited, allow BA inherited, allow current user inherited');
  assert.match(describeAcceptedSddl(SDDL_DRIVE_ROOT, user), /^owner other; group other; DACL /);
});

test('R34 A-032-02 RID-500 indicator: yes/no only', () => {
  assert.equal(isRid500Account('S-1-5-21-1111111111-2222222222-3333333333-500'), true);
  assert.equal(isRid500Account('S-1-5-21-1111111111-2222222222-3333333333-1001'), false);
  assert.equal(isRid500Account(SID.user), SID.user.endsWith('-500'));
  assert.equal(isRid500Account('S-1-5-18'), false);
  assert.equal(isRid500Account(null), null);
});

test('R34 A-032-02 principal tokens: aliases, current user or numeric, never the SID', () => {
  assert.equal(principalTokens(`O:LAG:${SID.user}D:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;LA)(A;OICIID;FA;;;S-1-5-21-9-9-9-1001)`, SID.user), 'BA, LA, SY, current user, numeric');
  assert.equal(principalTokens(SDDL_DRIVE_ROOT, SID.user).includes('S-1-'), false);
  assert.doesNotMatch(principalTokens(SDDL_A, null), /S-1-|\d{4,}/);
});
