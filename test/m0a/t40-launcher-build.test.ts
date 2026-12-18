/**
 * T40 (Assignment 004A, extended in 004A.3): the committed launcher binaries match their pinned
 * hashes, contain what the reviewed source says, and (where the cross
 * compiler is installed) rebuild byte-identically from that source.
 *
 * A hash produced by the same build as the binary is not independent proof
 * of source integrity: the rebuild sub-test is the check that ties the
 * reviewed source to the committed binary, and reviewers can repeat it on
 * their own machine (native/win-job-launcher/BUILD-INFO.md).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT_LAUNCHER_PATH, PINNED_LAUNCHER_SHA256, sha256File } from '../../src/m0/windows-containment.ts';
import { BREAKAWAY_PROBE, FAULT_LAUNCHER, REPO_ROOT, pinnedFixtureSha256 } from './helpers.ts';

const NATIVE = path.join(REPO_ROOT, 'native', 'win-job-launcher');

/** Names of the DLLs a PE file imports (import directory table). */
function peImports(file: string): { machine: number; dlls: string[] } {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('latin1', 0, 2), 'MZ');
  const pe = b.readUInt32LE(0x3c);
  assert.equal(b.toString('latin1', pe, pe + 4), 'PE\u0000\u0000');
  const machine = b.readUInt16LE(pe + 4);
  const sections = b.readUInt16LE(pe + 6);
  const optSize = b.readUInt16LE(pe + 20);
  const opt = pe + 24;
  assert.equal(b.readUInt16LE(opt), 0x20b, 'PE32+');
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
  const dlls: string[] = [];
  for (let d = rvaToOff(importRva); ; d += 20) {
    const nameRva = b.readUInt32LE(d + 12);
    if (nameRva === 0) break;
    const off = rvaToOff(nameRva);
    dlls.push(b.toString('latin1', off, b.indexOf(0, off)));
  }
  return { machine, dlls };
}

function compilerAvailable(): boolean {
  try {
    execFileSync('x86_64-w64-mingw32-gcc-win32', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

test('T40 launcher binaries: pinned hashes, imports, build variants, reproducible rebuild', async (t) => {
  await t.test('production launcher: file hash == SHA256SUMS == hash pinned in TypeScript', () => {
    const sums = fs.readFileSync(path.join(NATIVE, 'bin', 'SHA256SUMS'), 'utf8').trim();
    assert.equal(sums, `${PINNED_LAUNCHER_SHA256}  boardroom-job-launcher.exe`);
    assert.equal(sha256File(DEFAULT_LAUNCHER_PATH), PINNED_LAUNCHER_SHA256);
  });

  await t.test('test fixtures: fault-injection build and probe match their SHA256SUMS', () => {
    assert.equal(sha256File(FAULT_LAUNCHER), pinnedFixtureSha256('boardroom-job-launcher-faults.exe'));
    assert.equal(sha256File(BREAKAWAY_PROBE), pinnedFixtureSha256('breakaway-probe.exe'));
    assert.notEqual(pinnedFixtureSha256('boardroom-job-launcher-faults.exe'), PINNED_LAUNCHER_SHA256, 'the fault build can never pass for the production launcher');
  });

  await t.test('every binary is x64 and imports KERNEL32.dll only', () => {
    for (const f of [DEFAULT_LAUNCHER_PATH, FAULT_LAUNCHER, BREAKAWAY_PROBE]) {
      const { machine, dlls } = peImports(f);
      assert.equal(machine, 0x8664, `${path.basename(f)} is x64`);
      assert.deepEqual(dlls.map((d) => d.toUpperCase()), ['KERNEL32.DLL'], `${path.basename(f)} imports`);
    }
  });

  await t.test('the production binary carries no fault-injection code', () => {
    const prod = fs.readFileSync(DEFAULT_LAUNCHER_PATH).toString('latin1');
    const faults = fs.readFileSync(FAULT_LAUNCHER).toString('latin1');
    for (const marker of ['--fault', 'faults', 'skip-terminate', 'ignore-terminate', 'weaken-limits']) {
      assert.equal(prod.includes(marker), false, `production binary contains "${marker}"`);
      assert.equal(faults.includes(marker), true, `fault build contains "${marker}"`);
    }
    assert.ok(prod.includes('production'), 'production variant string');
  });

  await t.test('launcher source: one CreateProcessW, inside the job list, never breakaway, never by PID', () => {
    const src = fs.readFileSync(path.join(NATIVE, 'launcher.c'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal((code.match(/\bCreateProcessW\s*\(/g) ?? []).length, 1);
    assert.match(code, /PROC_THREAD_ATTRIBUTE_JOB_LIST/);
    assert.match(code, /PROC_THREAD_ATTRIBUTE_HANDLE_LIST/);
    assert.match(code, /CREATE_SUSPENDED/);
    assert.doesNotMatch(code, /CREATE_BREAKAWAY_FROM_JOB/);
    assert.doesNotMatch(code, /\bOpenProcess\b|\bOpenJobObject/);
    assert.doesNotMatch(code, /GetEnvironmentVariable|CreateFile|LoadLibrary|GetProcAddress|socket|Internet|WinHttp/);
    // Breakaway limits appear only in the fault-injection path.
    const lines = code.split('\n').filter((l) => /BREAKAWAY_OK/.test(l));
    assert.ok(lines.every((l) => /fault\("weaken-limits"\)/.test(l)), lines.join('\n'));
  });

  await t.test('job PID list is never read by indexing the one-element ProcessIdList array (004A.3, RC-1)', () => {
    for (const f of ['launcher.c', 'launcher-msg.h']) {
      const src = fs.readFileSync(path.join(NATIVE, f), 'utf8');
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(code, /ProcessIdList\s*\[/, `${f} indexes ProcessIdList`);
    }
    const msg = fs.readFileSync(path.join(NATIVE, 'launcher-msg.h'), 'utf8');
    assert.match(msg, /memcpy\s*\(/, 'entries are copied out of the raw buffer');
    assert.match(fs.readFileSync(path.join(NATIVE, 'launcher.c'), 'utf8'), /#include "launcher-msg\.h"/);
  });

  await t.test('rebuild from source is byte-identical (needs the cloud cross compiler)', { skip: compilerAvailable() ? false : 'x86_64-w64-mingw32-gcc-win32 not installed (expected on Windows; see BUILD-INFO.md for the independent rebuild procedure)' }, () => {
    const out = execFileSync('sh', [path.join(NATIVE, 'build.sh'), '--check'], { encoding: 'utf8' });
    assert.match(out, /OK: rebuild is byte-identical/);
  });
});
