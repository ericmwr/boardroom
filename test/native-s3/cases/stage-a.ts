/**
 * Stage A (read-only, any platform): S3-W01. Source fingerprint, the three
 * pinned binaries and the environment. Reads repository files only; starts
 * nothing.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PINNED_LAUNCHER_SHA256 } from '../../../src/m0/windows-containment.ts';
import { PINNED_WORKROOT_HELPER_SHA256, PINNED_WORKROOT_TESTVARIANT_SHA256, PRODUCTION_HELPER_PATH, TEST_VARIANT_HELPER_PATH } from '../../../src/workroot/helper-native.ts';
import { type NativeCase, expect } from '../support/case.ts';
import { requireTier } from '../support/gate.ts';
import { REPO_ROOT } from '../support/native-env.ts';

export const LAUNCHER_PATH = path.join(REPO_ROOT, 'native', 'win-job-launcher', 'bin', 'boardroom-job-launcher.exe');

export function sha256File(p: string): string | null {
  try {
    const st = fs.lstatSync(p);
    if (!st.isFile() || st.size > 1024 * 1024) return null;
    return createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  } catch {
    return null;
  }
}

/** Hash prefixes and pin agreement of the three binaries. */
export function binaryFacts(): { productionHelper: string; testVariantHelper: string; launcher: string; pinsMatch: { productionHelper: boolean; testVariantHelper: boolean; launcher: boolean } } {
  const p = sha256File(PRODUCTION_HELPER_PATH);
  const t = sha256File(TEST_VARIANT_HELPER_PATH);
  const l = sha256File(LAUNCHER_PATH);
  const pre = (h: string | null) => (h === null ? 'missing or unreadable' : h.slice(0, 16));
  return { productionHelper: pre(p), testVariantHelper: pre(t), launcher: pre(l), pinsMatch: { productionHelper: p === PINNED_WORKROOT_HELPER_SHA256, testVariantHelper: t === PINNED_WORKROOT_TESTVARIANT_SHA256, launcher: l === PINNED_LAUNCHER_SHA256 } };
}

export const STAGE_A_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W01',
    stage: 'A',
    needsBase: false,
    body: async (ctx) => {
      requireTier(ctx.auth, 'read-only');
      const b = binaryFacts();
      ctx.note(`production helper ${b.productionHelper}, test variant ${b.testVariantHelper}, launcher ${b.launcher}`);
      ctx.note(`source fingerprint ${ctx.auth.fingerprint} (compare with the value in the review record before stage C)`);
      const major = Number(process.versions.node.split('.')[0]);
      ctx.note(`Node ${process.versions.node}`);
      expect(major === 24, `Node.js 24 is required (found ${process.versions.node})`);
      expect(b.pinsMatch.productionHelper, 'the production helper does not equal its pin');
      expect(b.pinsMatch.testVariantHelper, 'the test-variant helper does not equal its pin');
      expect(b.pinsMatch.launcher, 'the containment launcher does not equal its pin');
      return { outcome: 'PASS' };
    },
  },
];
