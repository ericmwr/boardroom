/**
 * Stage D (EC-3b, Windows; needs E-2 (ii) and the native-run
 * authorization): rows that start the helper with `go` outside the journal
 * routine: S3-W02, W03, W04, W06, W07, W09, W11, W16, W17.
 *
 * Every target is checked against the registered base before the helper
 * starts; the test-variant helper also refuses natively anything that is
 * not <temp>\br-s3-<base>\<name>. Weakened descriptors are created only
 * when the base and %TEMP% are both private (FixtureBase.privateForWeakFixtures),
 * are never populated. The null-DACL variant is never created natively
 * (A-025-03). Since Assignment 008A (4C-1, 4C-2) neither is the empty DACL
 * (S3-W10 has no native case) nor no-user-entry (S3-W11 keeps deny-user-ea
 * and owner-rights and reports the retired variant as excluded); every
 * descriptor created here must pass the structural cleanability screen
 * (support/cleanability.ts, 4C-3), which the descriptor guard enforces
 * before the helper starts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildProbeTree } from '../../../src/readiness/fs-guard.ts';
import { defaultRunner, windowsPowerShellPathFor } from '../../../src/readiness/metadata-probe.ts';
import { evaluateContractA, evaluateInheritedContract, type TokenInfo } from '../../../src/readiness/sddl.ts';
import { fileIdentityFromStats } from '../../../src/workroot/file-identity.ts';
import { createProductionHelperLauncher } from '../../../src/workroot/helper-native.ts';
import type { AncestorIdentity } from '../../../src/workroot/journal-schema.ts';
import type { FixtureBase } from '../support/boundary.ts';
import { Blocked, type CaseContext, expect, type NativeCase } from '../support/case.ts';
import { type DescriptorName, descriptor } from '../support/descriptors.ts';
import { exclusiveWrite } from '../support/exclusive-file.ts';
import { requireTier } from '../support/gate.ts';
import { evaluateInheritedFile } from '../support/file-inheritance.ts';
import { describeRename, type PinnedRename, pinnedRenameProblem } from '../support/pin-evidence.ts';
import { describeProbeEntry, type ProbeEntryReading, readProbeEntry } from '../support/probe-entry.ts';
import { chainIdentities, currentToken, type DirectRun, productionLauncher, runHelperDirect, runProbe, testVariantLauncher } from '../support/native-env.ts';

/**
 * Access list of a folder or (fileAcl) a file, from one probe run.
 * 005B.3F.4A: `reading` says why an access list is missing (probe failed,
 * section incomplete, entry refused by the parser, entry error), so a probe
 * result problem is never reported as an inheritance finding; its
 * description is sanitized (fixed words, codes and counts only).
 */
export async function sddlOf(p: string, file = false): Promise<{ sddl: string | null; attributes: number | null; error: string | null; token: TokenInfo | null; reading: ProbeEntryReading }> {
  const nodes = buildProbeTree([file ? { path: p, api: path.win32, caseInsensitive: true, acl: 'none', fileAcl: true } : { path: p, api: path.win32, caseInsensitive: true, acl: 'leaf' }]);
  const sec = await runProbe(nodes, `${p.slice(0, 2)}\\`);
  const reading = readProbeEntry(sec, nodes.length - 1);
  return { sddl: reading.sddl, attributes: reading.attributes, error: reading.error ?? (reading.status === 'acl-read' || reading.status === 'no-acl' ? null : reading.status), token: sec?.token ?? null, reading };
}

function blockedIfNotStarted(run: DirectRun): void {
  if (run.blocked !== null) throw new Blocked(`${run.blocked} (N10: recorded; the affected tests stop here)`);
}

function describe(run: DirectRun): string {
  const r = run.result;
  const res = r === null ? `no result (${run.violation ?? 'unknown'})` : r.outcome === 'created' ? `created (verify ${r.verify}, linkCount ${r.linkCount})` : r.outcome === 'refused' ? `refused ${r.reason} (win32 ${r.win32})` : `created-unverifiable (win32 ${r.win32})`;
  return `${res}; exit ${String(run.exitCode)}; streams ${run.completion}`;
}

/** Creates one test-variant fixture with a fixed descriptor (no fault). */
async function createVariant(base: FixtureBase, name: string, d: DescriptorName): Promise<DirectRun> {
  if (descriptor(d).weakened && !base.privateForWeakFixtures()) throw new Blocked('the fixture base or %TEMP% is not private: weakened descriptors refused (see stage B)');
  const t = base.helperTarget(name);
  if (!t.ok) throw new Error(t.reason);
  const run = await runHelperDirect(testVariantLauncher(t.target, d, 'none'), chainIdentities(base.path));
  base.registerHelperResult(name, d, run.result);
  blockedIfNotStarted(run);
  return run;
}

function exists(p: string): boolean {
  try {
    fs.lstatSync(p);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

async function evaluateVariant(ctx: CaseContext, base: FixtureBase, name: string, d: DescriptorName, run: DirectRun, token: TokenInfo): Promise<void> {
  const spec = descriptor(d);
  ctx.note(`${d}: helper ${describe(run)}`);
  expect(run.result !== null && run.result.outcome !== 'refused', `${d}: the helper did not create the fixture`);
  if (run.result.outcome === 'created') expect(run.result.verify !== 'ok', `${d}: the helper's own verification accepted a non-contract-A descriptor`);
  const s = await sddlOf(base.abs(name));
  const a = evaluateContractA(s.sddl, { token });
  ctx.note(`${d}: probe contract A ${a.outcome}, confidentiality ${a.confidentiality}, usability ${a.usability}`);
  expect(a.outcome === spec.contractA, `${d}: contract A ${a.outcome}, expected ${spec.contractA}`);
  if (spec.confidentiality !== 'not-asserted') expect(a.confidentiality === spec.confidentiality, `${d}: confidentiality ${a.confidentiality}, expected ${spec.confidentiality}`);
  if (spec.usability !== 'not-asserted') expect(a.usability === spec.usability, `${d}: usability ${a.usability}, expected ${spec.usability}`);
}

export const STAGE_D_HELPER_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W02',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      const t = b.helperTarget('w02');
      if (!t.ok) throw new Error(t.reason);
      const run = await runHelperDirect(productionLauncher(t.target), chainIdentities(b.path));
      b.registerHelperResult('w02', 'private', run.result);
      blockedIfNotStarted(run);
      ctx.note(`helper: ${describe(run)}`);
      ctx.process('production helper', run.exitCode !== null);
      expect(run.result?.outcome === 'created' && run.result.verify === 'ok', 'the production helper did not create and verify the fixture');
      expect(run.completion === 'clean', 'output streams did not complete cleanly after exit (N15)');
      const token = await currentToken();
      if (token === null) throw new Blocked('the probe did not report the token');
      const helperA = evaluateContractA(run.result.sddl, { token });
      const probe = await sddlOf(t.target);
      const probeA = evaluateContractA(probe.sddl, { token });
      ctx.note(`contract A: helper read-back ${helperA.outcome}, probe ${probeA.outcome}`);
      expect(helperA.outcome === 'MET' && probeA.outcome === 'MET', 'contract A not met on real NTFS');
      const at = b.mkdir('w02\\attempts');
      if (!at.ok) throw new Error(`attempts\\: ${at.reason}`);
      const f = b.createFile('w02\\attempts\\usability-check.txt', exclusiveWrite('usability check\n'));
      if (!f.ok) throw new Error(`file: ${f.reason}`);
      const atProbe = await sddlOf(b.abs('w02\\attempts'));
      const fileProbe = await sddlOf(b.abs('w02\\attempts\\usability-check.txt'), true);
      // 005B.3F.4A (A-034-01): a missing probe result is reported as such, never as an inheritance finding.
      ctx.note(`probe: attempts\\ ${describeProbeEntry(atProbe.reading)}; file ${describeProbeEntry(fileProbe.reading)}`);
      expect(atProbe.reading.status === 'acl-read' && fileProbe.reading.status === 'acl-read', 'the probe did not return both access lists (a probe result problem, not an inheritance finding)');
      const bAt = evaluateInheritedContract('B', atProbe.sddl, { token });
      // F-3F4A-1: the file is judged by the file rule (inherited entries on a file carry ID only); the folder rule needs OICI.
      const cFile = evaluateInheritedFile(fileProbe.sddl, { token });
      ctx.note(`contract B (attempts\\) ${bAt.outcome}; contract C file rule (file) ${cFile.outcome}`);
      if (bAt.outcome !== 'MET') ctx.note(`contract B findings: ${bAt.findings.join(' ')} entries: ${bAt.entries.map((e) => `${e.principal} ${e.type} ${e.rights} ${e.flags || '-'}`).join('; ')}`);
      if (cFile.outcome !== 'MET') ctx.note(`file rule findings: ${cFile.findings.join(' ')} entries: ${cFile.entries.join('; ')}`);
      expect(bAt.outcome === 'MET' && cFile.outcome === 'MET', 'the children did not inherit exactly the three entries');
      expect(fs.readFileSync(b.abs('w02\\attempts\\usability-check.txt'), 'utf8') === 'usability check\n', 'the file could not be read back');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W03',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      const t = b.helperTarget('w03');
      if (!t.ok) throw new Error(t.reason);
      const chain = chainIdentities(b.path);
      const run = await runHelperDirect(productionLauncher(t.target), chain);
      b.registerHelperResult('w03', 'private', run.result);
      blockedIfNotStarted(run);
      expect(run.result?.outcome === 'created', `the helper did not create (${describe(run)})`);
      const node = fileIdentityFromStats(fs.lstatSync(t.target, { bigint: true }));
      const h = run.result.identity;
      ctx.note(`volume serial ${h.volumeSerial === node.volumeSerial ? 'equal' : 'DIFFERENT'}; file ID ${h.fileId === node.fileId ? 'equal' : 'DIFFERENT'}; creation time ${h.creationTime === node.creationTime ? 'equal' : `DIFFERENT by ${(BigInt(h.creationTime) - BigInt(node.creationTime)).toString()} x 100 ns`}`);
      const eq = (x: AncestorIdentity, y: AncestorIdentity) => x.volumeSerial === y.volumeSerial && x.fileId === y.fileId;
      const chainOk = run.result.ancestorIdentities.length === chain.length && run.result.ancestorIdentities.every((a, i) => eq(a, chain[i]!));
      ctx.note(`ancestor chain (${chain.length} components): ${chainOk ? 'every helper identity equals Node lstat' : 'DIFFERS'}`);
      expect(h.volumeSerial === node.volumeSerial && h.fileId === node.fileId && h.creationTime === node.creationTime, 'helper and Node identities differ (file-identity.ts mapping, J3)');
      expect(chainOk, 'the helper chain identities differ from C0 (N13)');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W04',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      const m = b.mkdir('w04');
      if (!m.ok) throw new Error(m.reason);
      const before = await sddlOf(b.abs('w04'));
      const run = await runHelperDirect(productionLauncher(b.abs('w04')), chainIdentities(b.path));
      blockedIfNotStarted(run);
      const after = await sddlOf(b.abs('w04'));
      ctx.note(`helper: ${describe(run)}; access list ${before.sddl === after.sddl ? 'unchanged' : 'CHANGED'}; entries ${fs.readdirSync(b.abs('w04')).length}`);
      expect(run.result?.outcome === 'refused' && run.result.reason === 'exists', 'the existing folder was not refused as exists');
      expect(before.sddl !== null && before.sddl === after.sddl, 'the existing folder\'s access list changed');
      expect(fs.readdirSync(b.abs('w04')).length === 0, 'something was written into the existing folder');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W06',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      // Target below a parent that does not exist: the production binary (the test variant accepts only direct children of the base).
      const why = b.checkBeforeMutation('w06m');
      if (why !== null) throw new Error(why);
      expect(!exists(b.abs('w06m')), 'the missing parent exists');
      const target = b.abs('w06m\\w06');
      const l = createProductionHelperLauncher(target, process.env);
      if (!l.ok) throw new Error(l.reason);
      const run = await runHelperDirect(l.launcher, chainIdentities(b.path));
      blockedIfNotStarted(run);
      ctx.note(`helper: ${describe(run)} (C0 cannot name a missing parent, so protocol 2 refuses before pinning or at pinning)`);
      expect(run.result?.outcome === 'refused' && (run.result.reason === 'parent-missing' || run.result.reason === 'ancestor-identity-mismatch'), 'not refused');
      expect(!exists(b.abs('w06m')) && !exists(target), 'something was created');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W07',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      const s = b.mkdir('w07s');
      if (!s.ok) throw new Error(s.reason);
      const j = b.junction('w07j', 'w07s', (target, link) => fs.symlinkSync(target, link, 'junction'));
      if (!j.ok) throw new Error(j.reason);
      const target = b.abs('w07j\\w07');
      const l = createProductionHelperLauncher(target, process.env);
      if (!l.ok) throw new Error(l.reason);
      // The chain names the junction's own identity as the parent (what an unguarded C0 would have seen).
      const chain = [...chainIdentities(b.path), ...chainIdentities(b.abs('w07j')).slice(-1)];
      const run = await runHelperDirect(l.launcher, chain);
      blockedIfNotStarted(run);
      ctx.note(`helper: ${describe(run)}; sibling entries ${fs.readdirSync(b.abs('w07s')).length}`);
      expect(run.result?.outcome === 'refused' && run.result.reason === 'ancestor-reparse', 'the junction ancestor was not refused as ancestor-reparse');
      expect(fs.readdirSync(b.abs('w07s')).length === 0, 'something was created through the junction');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W09',
    stage: 'D',
    needsBase: true,
    weakDescriptors: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      const token = await currentToken();
      if (token === null) throw new Blocked('the probe did not report the token');
      for (const [name, d] of [['w09u', 'extra-users-read'], ['w09p', 'not-protected']] as const) {
        const run = await createVariant(b, name, d);
        await evaluateVariant(ctx, b, name, d, run, token);
        const at = b.mkdir(`${name}\\attempts`);
        if (!at.ok) throw new Error(at.reason);
        const f = b.createFile(`${name}\\attempts\\f.txt`, exclusiveWrite('x'));
        if (!f.ok) throw new Error(f.reason);
        const atProbe = await sddlOf(b.abs(`${name}\\attempts`));
        const fileProbe = await sddlOf(b.abs(`${name}\\attempts\\f.txt`), true);
        ctx.note(`${d}: probe attempts\\ ${describeProbeEntry(atProbe.reading)}; file ${describeProbeEntry(fileProbe.reading)}`);
        const cb = evaluateInheritedContract('B', atProbe.sddl, { token });
        // F-3F4A-1: the file rule for the file (see file-inheritance.ts).
        const cc = evaluateInheritedFile(fileProbe.sddl, { token });
        ctx.note(`${d}: children contract B ${cb.outcome}, C file rule ${cc.outcome}`);
        if (d === 'extra-users-read') {
          expect(atProbe.reading.status === 'acl-read' && fileProbe.reading.status === 'acl-read', `${d}: the probe did not return both access lists (a probe result problem, not an inheritance finding)`);
          expect(cb.outcome === 'NOT_MET' && cc.outcome === 'NOT_MET', `${d}: children did not fail contracts B and C`);
        }
      }
      return { outcome: 'PASS' };
    },
  },
  // S3-W10 has no native case since Assignment 008A (owner decision 4C-1): the empty DACL is never created
  // natively again. Its one native read-back (Stage D Run 2) is recorded in the inventory as history; the
  // verdict stays covered by the cloud evaluator tests (S3-L25: s24, s42). The null DACL was never native (A-025-03).
  {
    id: 'S3-W11',
    stage: 'D',
    needsBase: true,
    weakDescriptors: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      const token = await currentToken();
      if (token === null) throw new Blocked('the probe did not report the token');
      // 008A (4C-2): no-user-entry is retired from native creation (same reopen and removal conflict as the
      // empty DACL, F-3F4C-3). The two variants below pass the structural cleanability screen; their removal
      // is observed only by this run's cleanup accounting, never assumed.
      for (const [name, d] of [['w11d', 'deny-user-ea'], ['w11o', 'owner-rights']] as const) {
        const run = await createVariant(b, name, d);
        await evaluateVariant(ctx, b, name, d, run, token);
      }
      ctx.excluded('no-user-entry creation and read-back: retired from native execution by 4C-2 (008A); simulation-only (S3-L25)');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W16',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      // (1) The parent (the base) cannot be renamed while the helper holds the chain pinned.
      const t = b.helperTarget('w16');
      if (!t.ok) throw new Error(t.reason);
      const alt = `${b.path}-r`;
      let rename: PinnedRename = { outcome: 'not-attempted', code: null };
      let targetAfter: 'absent' | 'present' | 'unknown' = 'unknown';
      let restored = '';
      const run = await runHelperDirect(testVariantLauncher(t.target, 'private', 'signal-after-pin'), chainIdentities(b.path), {
        // 008D: runs only after the helper's own `pinned` line. Everything here is synchronous.
        onPinned: () => {
          try {
            fs.renameSync(b.path, alt);
            rename = { outcome: 'succeeded', code: null };
          } catch (e) {
            rename = { outcome: 'refused', code: (e as NodeJS.ErrnoException).code ?? null };
          }
          if (rename.outcome === 'succeeded') {
            try {
              fs.renameSync(alt, b.path); // restore the registered name at once
            } catch (e) {
              restored = `; restoring the name FAILED (${(e as NodeJS.ErrnoException).code ?? 'error'}): the base is left at its original name plus "-r"`;
            }
          }
          // Still absent: the helper has not created yet, and it releases its pins only after creating.
          try {
            fs.lstatSync(t.target);
            targetAfter = 'present';
          } catch (e) {
            targetAfter = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'unknown';
          }
        },
      });
      b.registerHelperResult('w16', 'private', run.result);
      blockedIfNotStarted(run);
      const problem = pinnedRenameProblem({ pinned: run.pinned, rename, targetAfter, helperCreated: run.result?.outcome === 'created' && run.result.verify === 'ok', exitCode: run.exitCode, completion: run.completion });
      ctx.note(`chain reported pinned: ${run.pinned ? 'yes' : 'NO'}; rename of the pinned parent: ${describeRename(rename)}${restored}; target right after the attempt: ${targetAfter}; helper ${describe(run)}`);
      expect(problem === null, problem ?? '');
      // (2) N14: an authorization naming another identity for an ancestor is refused before creation.
      const s = b.mkdir('w16o');
      if (!s.ok) throw new Error(s.reason);
      const t2 = b.helperTarget('w16b');
      if (!t2.ok) throw new Error(t2.reason);
      const chain = chainIdentities(b.path);
      chain[chain.length - 1] = chainIdentities(b.abs('w16o')).at(-1)!; // as if the base had been swapped after C0
      const run2 = await runHelperDirect(testVariantLauncher(t2.target, 'private', 'none'), chain);
      b.registerHelperResult('w16b', 'private', run2.result);
      blockedIfNotStarted(run2);
      ctx.note(`swapped-ancestor authorization: ${describe(run2)}`);
      expect(run2.result?.outcome === 'refused' && run2.result.reason === 'ancestor-identity-mismatch', 'an authorization with a different ancestor identity was not refused (N14)');
      expect(!exists(t2.target), 'a folder was created despite the mismatch');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W17',
    stage: 'D',
    needsBase: true,
    body: async (ctx, base) => {
      requireTier(ctx.auth, 'ec3b');
      const b = base!;
      // Read-only: the 8.3 short form of the base, if the volume has one.
      const quoted = b.path.replace(/'/g, "''");
      const script = `(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${quoted}').ShortPath`;
      const sr = process.env.SystemRoot ?? 'C:\\Windows';
      const r = await defaultRunner(windowsPowerShellPathFor(sr), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { SystemRoot: sr }, 60_000);
      const short = r.stdout.trim();
      if (r.code !== 0 || short.length < 4 || !/^[A-Za-z]:\\/.test(short)) {
        ctx.note('the short form could not be read (COM unavailable or blocked): not testable');
        return { outcome: 'NOT_TESTABLE' };
      }
      if (short.toLowerCase() === b.path.toLowerCase()) {
        ctx.note('no 8.3 names on this volume: not testable');
        return { outcome: 'NOT_TESTABLE' };
      }
      // The short form must name the registered base itself.
      const st = fs.lstatSync(short, { bigint: true });
      expect(st.dev === b.identity.dev && st.ino === b.identity.ino, 'the short form does not name the registered base');
      const target = `${short}\\w17`;
      const l = createProductionHelperLauncher(target, process.env);
      if (!l.ok) {
        ctx.note(`refused before start by the Node lexical check (${l.reason})`);
        return { outcome: 'PASS' };
      }
      const run = await runHelperDirect(l.launcher, chainIdentities(b.path));
      b.registerHelperResult('w17', 'private', run.result);
      blockedIfNotStarted(run);
      ctx.note(`helper: ${describe(run)}`);
      expect(run.result?.outcome === 'refused' && run.result.reason === 'path-not-canonical', 'the short form was not refused as path-not-canonical');
      expect(!exists(b.abs('w17')), 'a folder was created through the short form');
      return { outcome: 'PASS' };
    },
  },
];
