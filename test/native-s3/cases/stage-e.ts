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
import type { InventoryResult } from '../support/completion.ts';
import { REPO_ROOT } from '../support/native-env.ts';

/**
 * The physical fixture inventory: names of %TEMP%\br-s3-* entries (the
 * names are random; nothing else of %TEMP% is kept or reported). A-025-07:
 * a listing that fails is reported as unavailable, never as "none".
 */
export function fixtureInventory(temp: string = os.tmpdir(), readdir: (p: string) => string[] = (p) => fs.readdirSync(p)): InventoryResult {
  try {
    return { status: 'collected', names: readdir(temp).filter((n) => n.startsWith(BASE_PREFIX)).sort() };
  } catch (e) {
    return { status: 'unavailable', reason: (e as NodeJS.ErrnoException | null)?.code ?? 'listing failed' };
  }
}

/**
 * Stage E's account of each present base, against the earlier runs'
 * ledgers and reports: never claimed by the current run (stage E creates
 * nothing). `declared`: recorded by an earlier run as preserved helper
 * output a case declared (exit 6); `left`: recorded as left for another
 * reason; `unrecorded`: no ledger of this output folder names it.
 */
export function classifyLeftovers(present: readonly string[], outputRoot: string, exceptFolder: string | null): { name: string; account: 'declared' | 'left' | 'unrecorded'; run: string | null }[] {
  let runs: string[];
  try {
    runs = fs.readdirSync(outputRoot).sort();
  } catch {
    runs = [];
  }
  const found = new Map<string, { account: 'declared' | 'left'; run: string }>();
  for (const r of runs) {
    if (r === exceptFolder) continue;
    type Local = { fixtures?: { left?: { base?: string; rel?: string; declared?: boolean }[] }; exitCode?: number };
    let local: Local | null;
    try {
      local = JSON.parse(fs.readFileSync(path.join(outputRoot, r, 'local-detail.json'), 'utf8')) as Local;
    } catch {
      local = null;
    }
    const ledgered = readLedgerBases(path.join(outputRoot, r, 'ledger.jsonl'));
    for (const name of ledgered) {
      if (!present.includes(name)) continue;
      const items = (local?.fixtures?.left ?? []).filter((l) => l.base === name);
      const declared = local?.exitCode === 6 && items.length > 0 && items.every((l) => l.declared === true);
      found.set(name, { account: declared ? 'declared' : 'left', run: r });
    }
  }
  return present.map((name) => {
    const f = found.get(name);
    return f === undefined ? { name, account: 'unrecorded' as const, run: null } : { name, account: f.account, run: f.run };
  });
}

function readLedgerBases(file: string): string[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = new Set<string>();
  for (const line of text.split('\n')) {
    try {
      const e = JSON.parse(line) as { event?: string; base?: string };
      if (e.event === 'base-intent' && typeof e.base === 'string') out.add(e.base);
    } catch {
      /* torn or empty line */
    }
  }
  return [...out];
}

export const OUTPUT_ROOT = path.join(REPO_ROOT, OUTPUT_ROOT_NAME);

export const STAGE_E_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W18',
    stage: 'E',
    needsBase: false,
    body: async (ctx) => {
      requireTier(ctx.auth, 'read-only');
      const inv = fixtureInventory();
      expect(inv.status === 'collected', `the fixture inventory could not be collected (${inv.status === 'unavailable' ? inv.reason : inv.status}): nothing can be concluded`);
      const left = inv.names;
      const ledgered = unfinishedBasesFromLedgers(OUTPUT_ROOT, path.basename(ctx.runDir));
      ctx.note(`%TEMP%\\br-s3-* entries: ${left.length}${left.length > 0 ? ` (${left.join(', ')})` : ''}`);
      // Earlier runs' objects: reported, never claimed by this run, never adopted or removed.
      for (const c of classifyLeftovers(left, OUTPUT_ROOT, path.basename(ctx.runDir))) ctx.note(`${c.name}: ${c.account === 'declared' ? `recorded by earlier run ${c.run} as declared preserved helper output (exit 6): keep it until the Architect has reviewed that run` : c.account === 'left' ? `recorded by earlier run ${c.run} as left in place` : 'not recorded by any run in this output folder (unrelated or unknown origin; never touched)'}`);
      ctx.note(`bases recorded by earlier runs without a complete cleanup: ${ledgered.length}${ledgered.length > 0 ? ` (${ledgered.join(', ')})` : ''}`);
      expect(left.length === 0, 'fixture folders are present in %TEMP% (listed above; none belongs to this stage E run): do not remove anything before the Architect has reviewed the run that left it; then follow the guide, stage E, "Manual removal"');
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
