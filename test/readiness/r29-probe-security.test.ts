/**
 * Assignment 005B.2B (S2, E-7 option A): the security section of the
 * existing read-only PowerShell 5.1 probe. Strict input and output
 * validation, one batched process per run, attributes before access lists,
 * nothing read through a reparse point, bounded output and time, and no
 * failure that can establish success. A fake runner stands in for
 * PowerShell; nothing is started.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessReadiness } from '../../src/readiness/assess.ts';
import { buildProbeInvocation, createWindowsProbe, isProbeSafePath, parseProbeOutput, parseSecuritySection, PROBE_INPUT_VARIABLE, PROBE_SCRIPT, validateSecurityRequest, type ProcessRunResult, type SecurityProbeRequest } from '../../src/readiness/metadata-probe.ts';
import { buildWorkRoot, driveOf, fakeOpts, fakeWindows, SDDL_A, SID, syntheticEvidence, WORK_ROOT } from './helpers.ts';

const REQ: SecurityProbeRequest = { paths: ['C:\\', 'C:\\BoardroomRuntime'], chainLength: 2, volumeRoot: 'C:\\' };
const goodPath = { attributes: 16, sddl: SDDL_A, error: null };
const goodToken = { userSid: SID.user, groupSids: [SID.users], elevated: false };
const goodSection = { token: goodToken, volume: { driveType: 'Fixed', driveFormat: 'NTFS' }, paths: [goodPath, goodPath] };

function runnerReturning(stdout: string, over: Partial<ProcessRunResult> = {}) {
  const calls: { executable: string; args: readonly string[]; env: Record<string, string> }[] = [];
  const runner = async (executable: string, args: readonly string[], env: Record<string, string>): Promise<ProcessRunResult> => {
    calls.push({ executable, args, env });
    return { code: 0, stdout, timedOut: false, spawnError: null, ...over };
  };
  return { runner, calls };
}

test('R29 probe script and invocation (E-7)', async (t) => {
  await t.test('attributes are read before the access list, and never through a reparse point', () => {
    const iAttr = PROBE_SCRIPT.indexOf('$a = [int]$it.Attributes');
    const iCheck = PROBE_SCRIPT.indexOf('($a -band 1024)');
    const iAcl = PROBE_SCRIPT.indexOf('Get-Acl -LiteralPath $p');
    assert.ok(iAttr > 0 && iCheck > iAttr && iAcl > iCheck, 'attributes, then the reparse check, then Get-Acl');
    assert.match(PROBE_SCRIPT, /if \(\(\$a -band 1024\) -ne 0\) \{ \$r\.error = 'reparse-point'[^\n]*\n\s*else \{ try \{ \$r\.sddl/);
    assert.match(PROBE_SCRIPT, /skipped-below-reparse-point/, 'paths below a reparse point in the chain are skipped');
    assert.match(PROBE_SCRIPT, /Get-Item -LiteralPath \$p -Force/);
  });

  await t.test('the script is fixed: paths are data, cmdlets are module-qualified, nothing is changed or elevated', () => {
    const code = PROBE_SCRIPT;
    assert.doesNotMatch(code, /Set-Acl|SetAccessControl|New-Item|Remove-Item|Rename-Item|Copy-Item|Move-Item|icacls|takeown|Start-Process|RunAs|Invoke-Expression|\biex\b|Add-Type|-Verb/i);
    for (const m of code.matchAll(/\b(Get-Acl|Get-Item|Get-AuthenticodeSignature|Get-ItemProperty|ConvertTo-Json|ConvertFrom-Json)\b/g)) {
      const before = code.slice(Math.max(0, m.index - 40), m.index);
      assert.match(before, /Microsoft\.PowerShell\.(?:Security|Management|Utility)\\$/, `${m[1]} is module-qualified`);
    }
    const inv = buildProbeInvocation({ systemRoot: 'C:\\Windows', parentEnv: {} }, [], { ...REQ, paths: ['C:\\', "C:\\a'; Remove-Item x"] });
    assert.equal(inv.executable, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    assert.deepEqual(inv.args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand']);
    const script = Buffer.from(inv.args[4]!, 'base64').toString('utf16le');
    assert.equal(script, PROBE_SCRIPT, 'the encoded command never depends on a path value');
    assert.ok(!inv.args.join(' ').includes('Remove-Item'));
    assert.deepEqual(JSON.parse(inv.env[PROBE_INPUT_VARIABLE]!).security, { paths: ['C:\\', "C:\\a'; Remove-Item x"], chainLength: 2, volumeRoot: 'C:\\' });
  });

  await t.test('strict input validation: only plain drive-letter paths, bounded count', () => {
    for (const ok of ['C:\\', 'C:\\BoardroomRuntime', 'D:\\a b\\c']) assert.ok(isProbeSafePath(ok), ok);
    for (const bad of ['relative', '\\\\server\\share', '\\\\?\\C:\\x', 'C:/x', 'C:\\a:stream', 'C:\\a*', 'C:\\a\nb', 'C:\\a\\\\b', `C:\\${'x'.repeat(300)}`]) assert.ok(!isProbeSafePath(bad), bad);
    assert.equal(validateSecurityRequest(REQ), null);
    assert.match(validateSecurityRequest({ ...REQ, chainLength: 3 }) ?? '', /chain/);
    assert.match(validateSecurityRequest({ ...REQ, volumeRoot: 'C:' }) ?? '', /volume/);
    assert.match(validateSecurityRequest({ paths: new Array(65).fill('C:\\'), chainLength: 0, volumeRoot: null }) ?? '', /too many/);
  });

  await t.test('an invalid request is never sent; the security result is null with a reason', async () => {
    const { runner, calls } = runnerReturning(JSON.stringify({ files: [], system: null, security: null }));
    const probe = createWindowsProbe({ systemRoot: 'C:\\Windows', parentEnv: {}, runner });
    const out = await probe.probe([], { paths: ['\\\\?\\C:\\x'], chainLength: 1, volumeRoot: null });
    assert.equal(calls.length, 1);
    assert.equal(JSON.parse(calls[0]!.env[PROBE_INPUT_VARIABLE]!).security, undefined);
    assert.deepEqual(out.security?.paths, [null]);
    assert.match(out.security?.error ?? '', /not sent/);
  });
});

test('R29 strict output parsing', async (t) => {
  await t.test('a well-formed section parses; PowerShell one-element unwrapping is tolerated', () => {
    const s = parseSecuritySection(goodSection, 2);
    assert.equal(s?.error, null);
    assert.deepEqual(s?.paths, [goodPath, goodPath]);
    const one = parseSecuritySection({ ...goodSection, token: { ...goodToken, groupSids: SID.users }, paths: goodPath }, 1);
    assert.equal(one?.error, null);
    assert.deepEqual(one?.token?.groupSids, [SID.users]);
  });

  await t.test('unknown, missing or mistyped fields and inconsistent entries are rejected', () => {
    assert.equal(parseSecuritySection({ ...goodSection, extra: 1 }, 2), null);
    assert.equal(parseSecuritySection({ token: null, volume: null }, 2), null);
    assert.equal(parseSecuritySection('text', 2), null);
    const cases: [unknown, RegExp][] = [
      [{ ...goodSection, token: { ...goodToken, extra: true } }, /token/],
      [{ ...goodSection, token: { ...goodToken, userSid: 'tester' } }, /token/],
      [{ ...goodSection, token: { ...goodToken, elevated: 'no' } }, /token/],
      [{ ...goodSection, volume: { driveType: 'Fixed' } }, /volume/],
      [{ ...goodSection, volume: { driveType: 'Fixed; rm', driveFormat: 'NTFS' } }, /volume/],
      [{ ...goodSection, paths: [goodPath] }, /count/],
      [{ ...goodSection, paths: [goodPath, { ...goodPath, extra: 1 }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { ...goodPath, sddl: 'O:BA "x"' }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { ...goodPath, error: 'other' }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { attributes: 0x410, sddl: SDDL_A, error: 'reparse-point' }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { attributes: 0x410, sddl: null, error: null }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { attributes: 16, sddl: null, error: 'reparse-point' }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { attributes: null, sddl: SDDL_A, error: 'skipped-below-reparse-point' }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { attributes: 16, sddl: null, error: null }] }, /malformed/],
      [{ ...goodSection, paths: [goodPath, { attributes: -1, sddl: SDDL_A, error: null }] }, /malformed/],
    ];
    for (const [raw, re] of cases) {
      const s = parseSecuritySection(raw, 2);
      assert.match(s?.error ?? '', re, JSON.stringify(raw).slice(0, 120));
    }
  });

  await t.test('malformed or truncated output never establishes success', () => {
    const whole = JSON.stringify({ files: [], system: null, security: goodSection });
    const truncated = parseProbeOutput(whole.slice(0, whole.length - 20), 0, 2);
    assert.equal(truncated.security, null);
    assert.match(truncated.error ?? '', /not valid JSON/);
    const missing = parseProbeOutput(JSON.stringify({ files: [], system: null }), 0, 2);
    assert.equal(missing.security, null);
  });

  await t.test('timeout, spawn failure, non-zero exit and oversized output give no security data', async () => {
    const valid = JSON.stringify({ files: [], system: null, security: goodSection });
    const variants: [Partial<ProcessRunResult> & { stdout?: string }, RegExp][] = [
      [{ timedOut: true }, /timed out/],
      [{ spawnError: 'ENOENT' }, /could not start/],
      [{ code: 1 }, /exited/],
      [{ stdout: 'x'.repeat(1024 * 1024) }, /bound/],
    ];
    for (const [over, re] of variants) {
      const { runner } = runnerReturning(over.stdout ?? valid, over);
      const out = await createWindowsProbe({ systemRoot: 'C:\\Windows', parentEnv: {}, runner }).probe([], REQ);
      assert.equal(out.security, null, String(re));
      assert.match(out.error ?? '', re);
    }
  });
});

test('R29 one batched probe process per run, and probe failure maps to UNCERTAIN (RW-L11)', async (t) => {
  await t.test('executables, the work-root chain and the homes go to a single probe call', async () => {
    const w = fakeWindows('r29-batch');
    const drive = driveOf(w);
    buildWorkRoot(drive, WORK_ROOT);
    const { runner, calls } = runnerReturning(JSON.stringify({ files: [], system: null, security: null }));
    const probe = createWindowsProbe({ systemRoot: 'C:\\Windows', parentEnv: {}, runner });
    await assessReadiness(fakeOpts(w, { probe, workRootIo: drive, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: syntheticEvidence() }));
    assert.equal(calls.length, 1, 'one PowerShell process');
    const sent = JSON.parse(calls[0]!.env[PROBE_INPUT_VARIABLE]!).security as SecurityProbeRequest;
    assert.deepEqual(sent.paths, ['C:\\', WORK_ROOT, `${WORK_ROOT}\\attempts`]);
    assert.equal(sent.chainLength, 3);
  });

  await t.test('probe unavailable, timed out or malformed: UNCERTAIN, never OK', async () => {
    for (const over of [{ timedOut: true }, { spawnError: 'blocked' }, { stdout: '{"files":[],"system":null,"security":{"token":null}}' }] as Partial<ProcessRunResult>[]) {
      const w = fakeWindows('r29-fail');
      const drive = driveOf(w);
      buildWorkRoot(drive, WORK_ROOT);
      const { runner } = runnerReturning(over.stdout ?? '', over);
      const probe = createWindowsProbe({ systemRoot: 'C:\\Windows', parentEnv: {}, runner });
      const a = await assessReadiness(fakeOpts(w, { probe, workRootIo: drive, workRootOverride: WORK_ROOT, workRootOwnershipEvidence: syntheticEvidence() }));
      assert.equal(a.environment.workRoot.status, 'UNCERTAIN', JSON.stringify(over));
      for (const p of a.providers) assert.notEqual(p.readiness, 'READY');
    }
  });
});
