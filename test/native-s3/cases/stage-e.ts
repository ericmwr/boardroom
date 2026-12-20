/**
 * Stage E (read-only): S3-W18 (leftover accounting) and S3-W19
 * (sanitization of every shareable report of the earlier stages). Removes
 * nothing: leftovers are listed by name with the guide's manual steps.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BASE_PREFIX } from '../support/boundary.ts';
import { expect, type NativeCase } from '../support/case.ts';
import { OUTPUT_ROOT_NAME, sanitizationFindings, sanitizeContext, unfinishedBasesFromLedgers } from '../support/evidence.ts';
import { requireTier } from '../support/gate.ts';
import { REPO_ROOT } from '../support/native-env.ts';

/** Names of %TEMP%\br-s3-* entries (the names are random; nothing else of %TEMP% is kept or reported). */
export function leftoverBases(temp: string = os.tmpdir()): string[] {
  try {
    return fs.readdirSync(temp).filter((n) => n.startsWith(BASE_PREFIX)).sort();
  } catch {
    return [];
  }
}

export const OUTPUT_ROOT = path.join(REPO_ROOT, OUTPUT_ROOT_NAME);

export const STAGE_E_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W18',
    stage: 'E',
    needsBase: false,
    body: async (ctx) => {
      requireTier(ctx.auth, 'read-only');
      const left = leftoverBases();
      const ledgered = unfinishedBasesFromLedgers(OUTPUT_ROOT, path.basename(ctx.runDir));
      ctx.note(`%TEMP%\\br-s3-* entries: ${left.length}${left.length > 0 ? ` (${left.join(', ')})` : ''}`);
      ctx.note(`bases recorded by earlier runs without a complete cleanup: ${ledgered.length}${ledgered.length > 0 ? ` (${ledgered.join(', ')})` : ''}`);
      expect(left.length === 0, 'fixture folders are left in %TEMP%: follow the guide, stage E, "Manual removal"');
      return { outcome: 'PASS' };
    },
  },
  {
    id: 'S3-W19',
    stage: 'E',
    needsBase: false,
    body: async (ctx) => {
      requireTier(ctx.auth, 'read-only');
      const sctx = sanitizeContext(process.env, REPO_ROOT, process.platform === 'win32');
      let runs: string[] = [];
      try {
        runs = fs.readdirSync(OUTPUT_ROOT).sort();
      } catch {
        runs = [];
      }
      let checked = 0;
      const bad: string[] = [];
      for (const r of runs) {
        for (const f of ['report.md', 'report.json']) {
          let text: string;
          try {
            text = fs.readFileSync(path.join(OUTPUT_ROOT, r, f), 'utf8');
          } catch {
            continue;
          }
          checked++;
          const findings = sanitizationFindings([text], sctx);
          if (findings.length > 0) bad.push(`${r}/${f}: ${findings.join(', ')}`);
        }
      }
      ctx.note(`shareable reports checked: ${checked}; with findings: ${bad.length}${bad.length > 0 ? ` (${bad.join('; ')})` : ''}`);
      expect(checked > 0, 'no shareable report found to check');
      expect(bad.length === 0, 'a shareable report failed the sanitization check: do not share it');
      return { outcome: 'PASS' };
    },
  },
];
