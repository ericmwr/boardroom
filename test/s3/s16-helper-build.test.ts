/**
 * S3.2 native helper build and review checks (Assignment 005B.3C).
 * Matrix rows: S3-L37 (byte-identical helper rebuild, also from a clean
 * temporary copy of the sources at another absolute path), S3-L38 (the
 * containment launcher rebuilds byte-identically and its pin is unchanged).
 * Plus static review aids: PE format, exact import lists, no test-variant
 * code in the production binary, and source rules (one CreateDirectoryW,
 * no deletion, no permission change, no process start, no SDDL parsing,
 * no FILE_SHARE_DELETE, test-only code only under BOARDROOM_WORKROOT_TESTING).
 *
 * No binary is executed. The rebuild sub-tests need the cloud cross
 * compiler and are skipped where it is absent (for example on Windows).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PINNED_LAUNCHER_SHA256 } from '../../src/m0/windows-containment.ts';
import { PINNED_WORKROOT_HELPER_SHA256, PINNED_WORKROOT_TESTVARIANT_SHA256, PRODUCTION_HELPER_PATH, TEST_VARIANT_HELPER_PATH } from '../../src/workroot/helper-native.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NATIVE = path.join(REPO, 'native', 'win-workroot-helper');
const sha256 = (f: string): string => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function compilerAvailable(): boolean {
  try {
    execFileSync('x86_64-w64-mingw32-gcc-win32', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
const NO_CC = compilerAvailable() ? false : 'x86_64-w64-mingw32-gcc-win32 not installed (expected on Windows; see BUILD-INFO.md for the independent rebuild procedure)';

/** PE32+ facts: machine, characteristics, timestamp, subsystem, and the imported functions per DLL. */
function peInfo(file: string): { machine: number; timestamp: number; subsystem: number; dllCharacteristics: number; imports: Record<string, string[]> } {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('latin1', 0, 2), 'MZ');
  const pe = b.readUInt32LE(0x3c);
  assert.equal(b.toString('latin1', pe, pe + 4), 'PE\u0000\u0000');
  const machine = b.readUInt16LE(pe + 4);
  const sections = b.readUInt16LE(pe + 6);
  const timestamp = b.readUInt32LE(pe + 8);
  const optSize = b.readUInt16LE(pe + 20);
  const opt = pe + 24;
  assert.equal(b.readUInt16LE(opt), 0x20b, 'PE32+');
  const subsystem = b.readUInt16LE(opt + 68);
  const dllCharacteristics = b.readUInt16LE(opt + 70);
  const importRva = b.readUInt32LE(opt + 112 + 8);
  const secTable = opt + optSize;
  const rvaToOff = (rva: number): number => {
    for (let i = 0; i < sections; i++) {
      const s = secTable + i * 40;
      const va = b.readUInt32LE(s + 12);
      const size = Math.max(b.readUInt32LE(s + 8), b.readUInt32LE(s + 16));
      if (rva >= va && rva < va + size) return rva - va + b.readUInt32LE(s + 20);
    }
    throw new Error('rva outside sections');
  };
  const cstr = (off: number): string => b.toString('latin1', off, b.indexOf(0, off));
  const imports: Record<string, string[]> = {};
  for (let d = rvaToOff(importRva); ; d += 20) {
    const lookupRva = b.readUInt32LE(d) || b.readUInt32LE(d + 16);
    const nameRva = b.readUInt32LE(d + 12);
    if (nameRva === 0) break;
    const names: string[] = [];
    for (let e = rvaToOff(lookupRva); ; e += 8) {
      const v = b.readBigUInt64LE(e);
      if (v === 0n) break;
      assert.equal(v >> 63n, 0n, 'imports by name only, never by ordinal');
      names.push(cstr(rvaToOff(Number(v & 0x7fffffffn)) + 2));
    }
    imports[cstr(rvaToOff(nameRva)).toUpperCase()] = names.sort();
  }
  return { machine, timestamp, subsystem, dllCharacteristics, imports };
}

const EXPECTED_IMPORTS = {
  'ADVAPI32.DLL': [
    'AddAccessAllowedAceEx', 'CheckTokenMembership', 'ConvertSecurityDescriptorToStringSecurityDescriptorW', 'CopySid', 'CreateWellKnownSid', 'EqualSid', 'GetAce', 'GetAclInformation', 'GetKernelObjectSecurity',
    'GetLengthSid', 'GetSecurityDescriptorControl', 'GetSecurityDescriptorDacl', 'GetSecurityDescriptorOwner', 'GetSidSubAuthority', 'GetSidSubAuthorityCount', 'GetTokenInformation', 'InitializeAcl',
    'InitializeSecurityDescriptor', 'IsValidAcl', 'IsValidSecurityDescriptor', 'IsValidSid', 'OpenProcessToken', 'OpenThreadToken', 'SetSecurityDescriptorControl', 'SetSecurityDescriptorDacl', 'SetSecurityDescriptorOwner',
  ],
  'KERNEL32.DLL': [
    'CloseHandle', 'CompareStringOrdinal', 'CreateDirectoryW', 'CreateFileW', 'ExitProcess', 'GetCommandLineW', 'GetCurrentProcess', 'GetCurrentProcessId', 'GetCurrentThread', 'GetDriveTypeW', 'GetFileInformationByHandle',
    'GetFileInformationByHandleEx', 'GetFileType', 'GetFinalPathNameByHandleW', 'GetFullPathNameW', 'GetLastError', 'GetProcessTimes', 'GetStdHandle', 'GetSystemTimeAsFileTime', 'GetTickCount64',
    'GetVolumeInformationByHandleW', 'LocalFree', 'PeekNamedPipe', 'ReadFile', 'Sleep', 'WriteFile',
  ],
};

test('S3.2 helper binaries: PE32+ x64 console, no timestamp, ASLR/DEP, exact import lists', () => {
  for (const [f, extra] of [[PRODUCTION_HELPER_PATH, []], [TEST_VARIANT_HELPER_PATH, ['AddAccessDeniedAceEx']], [TEST_VARIANT_HELPER_PATH, ['GetEnvironmentVariableW', 'SHGetFolderPathW']]] as [string, string[]][]) {
    const pe = peInfo(f);
    assert.equal(pe.machine, 0x8664);
    assert.equal(pe.timestamp, 0, 'no link time stamp (reproducible)');
    assert.equal(pe.subsystem, 3, 'console');
    assert.equal(pe.dllCharacteristics & 0x0160, 0x0160, 'high-entropy ASLR, dynamic base, NX');
    if (f === PRODUCTION_HELPER_PATH) {
      assert.deepEqual(Object.keys(pe.imports).sort(), ['ADVAPI32.DLL', 'KERNEL32.DLL']);
      assert.deepEqual(pe.imports, EXPECTED_IMPORTS, 'production import list (review map)');
    } else {
      // 005B.3F.2 (design R): the test variant alone also imports SHGetFolderPathW from SHELL32 (the known Local folder).
      assert.deepEqual(Object.keys(pe.imports).sort(), ['ADVAPI32.DLL', 'KERNEL32.DLL', 'SHELL32.DLL']);
      assert.deepEqual(pe.imports['SHELL32.DLL'], ['SHGetFolderPathW'], 'the test variant imports exactly one SHELL32 function');
      assert.equal(pe.imports['KERNEL32.DLL']!.includes('GetTempPathW'), false, 'design R: the test variant no longer reads the temporary folder');
      const all = [...pe.imports['ADVAPI32.DLL']!, ...pe.imports['KERNEL32.DLL']!, ...pe.imports['SHELL32.DLL']!];
      for (const x of extra) assert.ok(all.includes(x), `test variant imports ${x}`);
    }
  }
  const prod = peInfo(PRODUCTION_HELPER_PATH).imports;
  const forbidden = /^(DeleteFile|RemoveDirectory|MoveFile|ReplaceFile|CopyFile|SetFile(Security|Attributes|InformationByHandle)|SetSecurityInfo|SetNamedSecurityInfo|SetKernelObjectSecurity|CreateProcess|ShellExecute|WinExec|LoadLibrary|GetProcAddress|ConvertStringSecurityDescriptor|CreateHardLink|CreateSymbolicLink|DeviceIoControl|TerminateProcess|OpenProcess$|AdjustTokenPrivileges|ImpersonateLoggedOnUser|SetThreadToken|DuplicateToken|GetTempPath|AddAccessDeniedAce|SHGetFolderPath|SHGetKnownFolderPath|GetEnvironmentVariable)/;
  for (const names of Object.values(prod)) for (const n of names) assert.doesNotMatch(n, forbidden, `production must not import ${n}`);
});

test('S3.2 production binary carries no test-variant code or names', () => {
  const prod = fs.readFileSync(PRODUCTION_HELPER_PATH).toString('latin1');
  const testv = fs.readFileSync(TEST_VARIANT_HELPER_PATH).toString('latin1');
  // ('null-dacl' and 'not-protected' are also verification results of the production helper, so they are not markers.)
  for (const marker of ['empty-dacl', 'extra-users-read', 'deny-user-ea', 'owner-rights', 'no-user-entry', 'exit-after-create', 'pause-after-pin', 'bad-output', 'signal-after-pin', 'pinned', 'fixture-boundary', 'br-s3-']) {
    assert.equal(prod.includes(marker), false, `production contains "${marker}"`);
    assert.equal(testv.includes(marker), true, `test variant contains "${marker}"`);
  }
  assert.ok(prod.includes('"production"') || prod.includes('production'), 'production variant name');
  assert.equal(prod.includes('"test"'), false);
});

function codeOf(file: string): string {
  return fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/** Lines of the source that lie outside every #ifdef BOARDROOM_WORKROOT_TESTING ... #endif region. */
function productionLines(code: string): string[] {
  const out: string[] = [];
  const stack: boolean[] = [];
  for (const line of code.split('\n')) {
    const t = line.trim();
    if (/^#\s*if/.test(t)) {
      stack.push(/^#\s*ifdef\s+BOARDROOM_WORKROOT_TESTING\b/.test(t));
      continue;
    }
    if (/^#\s*else/.test(t)) {
      // The #else of a TESTING region is production code; any other #else keeps its region's state.
      if (stack.length > 0 && stack[stack.length - 1] === true) stack[stack.length - 1] = false;
      continue;
    }
    if (/^#\s*endif/.test(t)) {
      stack.pop();
      continue;
    }
    if (!stack.includes(true)) out.push(line);
  }
  return out;
}

test('S3.2 helper source review rules', () => {
  const c = codeOf(path.join(NATIVE, 'helper.c'));
  const h = codeOf(path.join(NATIVE, 'helper-pure.h'));
  // Test code is only ever added, never swapped in: the single #else selects the reported variant name.
  assert.equal((c.match(/#\s*else/g) ?? []).length, 0);
  assert.equal((h.match(/#\s*else/g) ?? []).length, 1);
  assert.match(h, /#ifdef BOARDROOM_WORKROOT_TESTING\s+static const char \*const HP_DESC_NAMES[\s\S]*?#define HP_VARIANT_NAME "test"\s+#else\s+#define HP_VARIANT_NAME "production"\s+#endif/);
  assert.equal((c.match(/\bCreateDirectoryW\s*\(/g) ?? []).length, 1, 'exactly one file-system write');
  assert.equal((c.match(/\bCreateFileW\s*\(/g) ?? []).length, 1, 'one open function (open_dir)');
  assert.match(c, /OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS \| FILE_FLAG_OPEN_REPARSE_POINT/);
  assert.doesNotMatch(c, /FILE_SHARE_DELETE/, 'pinned handles never share delete');
  assert.doesNotMatch(c, /\b(DeleteFile|RemoveDirectory|MoveFile|SetFileSecurity|SetSecurityInfo|SetNamedSecurityInfo|SetKernelObjectSecurity|SetFileAttributes|SetFileInformationByHandle|CreateProcess|ShellExecute|LoadLibrary|GetProcAddress|ConvertStringSecurityDescriptorToSecurityDescriptor|HeapAlloc|VirtualAlloc|malloc|TerminateProcess|OpenProcess\b|AdjustTokenPrivileges)\w*/);
  assert.doesNotMatch(c, /\bWriteFile\s*\(\s*(?!g_out\b)/, 'WriteFile only to standard output');
  assert.doesNotMatch(c + h, /\bstrcpy|\bstrcat|\bsprintf|\bwcscpy/, 'no unbounded copies');
  // Test-only behaviour exists only under BOARDROOM_WORKROOT_TESTING.
  const prodC = productionLines(c).join('\n');
  const prodH = productionLines(h).join('\n');
  assert.doesNotMatch(prodC, /GetTempPathW|SHGetFolderPathW|GetEnvironmentVariableW|shlobj|hp_fixture_|HP_DESC_(?!PRIVATE|COUNT)\w+|HP_FAULT_(?!NONE|COUNT)\w+|AddAccessDeniedAceEx|Sleep\(2000\)|hp_msg_pinned|ExitProcess\(HP_EXIT_FAULT\)|g_users_sid|g_owner_rights_sid/);
  assert.doesNotMatch(prodH, /hp_fixture_|HP_FIXTURE_|HP_DESC_NAMES|HP_FAULT_NAMES|HP_DESC_(?!PRIVATE|COUNT)\w+|HP_FAULT_(?!NONE|COUNT)\w+|hp_msg_pinned/);
  assert.match(prodH, /#define HP_VARIANT_NAME "production"/);
  // The descriptor: three OICI full-control entries, protected, owner the token user (contract A).
  assert.match(c, /case HP_DESC_PRIVATE:\s*ok = allow\(acl, oici, FILE_ALL_ACCESS, g_user_sid\) && allow\(acl, oici, FILE_ALL_ACCESS, g_system_sid\) && allow\(acl, oici, FILE_ALL_ACCESS, g_admins_sid\);/);
  assert.match(c, /SetSecurityDescriptorOwner\(sd, \(PSID\)g_user_sid, FALSE\)/);
  assert.match(c, /SECURITY_DESCRIPTOR_CONTROL control = SE_DACL_PROTECTED \| SE_DACL_AUTO_INHERITED;/);
  // The deadline is checked immediately before the one write.
  assert.match(c, /return finish_refused\("deadline-exceeded", 0\);\s*SECURITY_ATTRIBUTES sa;[\s\S]{0,200}if \(!CreateDirectoryW\(g_path, &sa\)\)/);
  // Nothing touches the file system before go: the first CreateFileW/CreateDirectoryW/GetFullPathNameW call comes after wait_for_go.
  const goAt = c.indexOf('GoResult go = read_authorization(');
  assert.ok(goAt > 0);
  // A-023-03: the frame is read to end of input; nothing is accepted while input stays open.
  assert.match(c, /if \(e == ERROR_BROKEN_PIPE \|\| e == ERROR_PIPE_NOT_CONNECTED \|\| e == ERROR_NO_DATA\) break;/);
  assert.match(c, /switch \(hp_parse_auth\(g_auth_buf, have, &g_auth\)\)/);
  // A-023-01: the pinned chain is compared with the authorized chain after pinning, while the handles are held, before the one write.
  const pinAt = c.indexOf('const char *pin = pin_ancestors(&win32);');
  const chainAt = c.indexOf('if (!hp_chain_equal(&g_auth, g_anc_id, g_anc_count)) return finish_refused("ancestor-identity-mismatch", 0);');
  const writeAt = c.indexOf('if (!CreateDirectoryW(g_path, &sa))');
  assert.ok(pinAt > goAt && chainAt > pinAt && writeAt > chainAt, 'go, then pin, then compare, then create');
  assert.equal(c.slice(chainAt, writeAt).includes('cleanup('), false, 'no handle is released between the comparison and the creation');
  assert.match(c, /hp_ancestor_ends\(g_args.path, g_args.path_len, ends, HP_MAX_COMPONENTS\) != g_auth.count\) return finish_refused\("ancestor-identity-mismatch", 0\);/);
  for (const fsCall of ['open_dir(', 'CreateDirectoryW(g_path', 'GetFullPathNameW(', 'SHGetFolderPathW(', 'GetEnvironmentVariableW(', 'pin_ancestors(&']) {
    const runAt = c.indexOf('static DWORD run(void)');
    assert.ok(c.indexOf(fsCall, runAt) > goAt, `${fsCall} only after go`);
  }
});

test('S3-L37 helper rebuild is byte-identical (build.sh --check)', { skip: NO_CC }, () => {
  const out = execFileSync('sh', [path.join(NATIVE, 'build.sh'), '--check'], { encoding: 'utf8' });
  assert.match(out, /OK: rebuild is byte-identical/);
  assert.match(out, new RegExp(`rebuilt boardroom-workroot.exe +${PINNED_WORKROOT_HELPER_SHA256}`));
  assert.match(out, new RegExp(`rebuilt boardroom-workroot-testvariant.exe +${PINNED_WORKROOT_TESTVARIANT_SHA256}`));
});

test('S3-L37 helper rebuild from a clean temporary copy at another absolute path gives the same bytes', { skip: NO_CC }, () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'br-s3l37-clean-'));
  try {
    const dst = path.join(base, 'elsewhere', 'native', 'win-workroot-helper');
    fs.mkdirSync(dst, { recursive: true });
    for (const f of ['helper.c', 'helper-pure.h', 'build.sh']) fs.copyFileSync(path.join(NATIVE, f), path.join(dst, f));
    execFileSync('sh', [path.join(dst, 'build.sh')], { stdio: 'ignore' });
    assert.equal(sha256(path.join(dst, 'bin', 'boardroom-workroot.exe')), PINNED_WORKROOT_HELPER_SHA256);
    assert.equal(sha256(path.join(base, 'elsewhere', 'test', 'fixtures', 'win-workroot-helper', 'boardroom-workroot-testvariant.exe')), PINNED_WORKROOT_TESTVARIANT_SHA256);
  } finally {
    fs.rmSync(base, { recursive: true, force: true }); // this run's own temporary build folder (Linux)
  }
});

test('S3-L38 containment launcher: pin unchanged and rebuild byte-identical', { skip: NO_CC }, () => {
  assert.equal(PINNED_LAUNCHER_SHA256, '85abf9ff63c85e26a24000ca05d5da261ecced9e2742c8a7dfa5d09fe4e30c09');
  assert.equal(fs.readFileSync(path.join(REPO, 'native', 'win-job-launcher', 'bin', 'SHA256SUMS'), 'utf8').trim(), `${PINNED_LAUNCHER_SHA256}  boardroom-job-launcher.exe`);
  const out = execFileSync('sh', [path.join(REPO, 'native', 'win-job-launcher', 'build.sh'), '--check'], { encoding: 'utf8' });
  assert.match(out, /OK: rebuild is byte-identical/);
  // The helper's build never names the launcher's sources or outputs.
  assert.doesNotMatch(fs.readFileSync(path.join(NATIVE, 'build.sh'), 'utf8').replace(/^#.*$/gm, ''), /win-job-launcher|launcher\.c|launcher-msg/);
});
