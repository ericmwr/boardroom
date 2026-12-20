/**
 * Stage E (read-only): S3-W18 (leftover accounting) and S3-W19
 * (sanitization of every shareable report of the earlier stages). Removes
 * nothing: leftovers are listed by name with the guide's manual steps.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Identity } from '../support/boundary.ts';
import { expect, type NativeCase } from '../support/case.ts';
import { OUTPUT_ROOT_NAME, sanitizationFindings, sanitizeContext, unfinishedBasesFromLedgers } from '../support/evidence.ts';
import { requireTier } from '../support/gate.ts';
import type { InventoryResult } from '../support/completion.ts';
import { guardedInventory, type InventoryPorts } from '../support/container.ts';
import { ACKNOWLEDGED_WORDING, classifyInventory, classReason, type NameClass } from '../support/legacy-names.ts';
import { REPO_ROOT, windowsInventoryPorts } from '../support/native-env.ts';

/** Marks a name found by the legacy listing of %TEMP% (005B.3E layout; never created by design R). */
export const LEGACY_TEMP_MARK = '%TEMP%\\';

/**
 * 005B.3F.2 (design R), guarded since 005B.3F.2A (A-027-02): the read-only
 * inventory of %LOCALAPPDATA%\br-s3-* (the run containers), plus the legacy
 * %TEMP%\br-s3-* names of the 005B.3E layout marked with LEGACY_TEMP_MARK,
 * so an old fixture still blocks stages C and D. Local comes from both
 * sources, which must agree; both chains pass both detections parent first
 * before anything is listed (container.ts guardedInventory); `priorLocal`
 * adds identity continuity for the final inventory of a run. Any failure
 * makes the inventory unavailable, never "none". Read-only: no stage creates
 * anything through this path, and listing %TEMP% needs no G9 (the known
 * %TEMP% G9 failure never blocks it by itself).
 *
 * 005B.3F.3D (O-L1, A-029-01): every name is classified by name only
 * (support/legacy-names.ts). `names` keeps exactly the blocking names (as
 * before); acknowledged historical regression names of the legacy %TEMP%
 * listing are returned separately in `acknowledged` and never block; no
 * acknowledged entry is ever opened, resolved, inspected or removed.
 */
export async function localFixtureInventory(ports: InventoryPorts = windowsInventoryPorts(), priorLocal: readonly Identity[] | null = null): Promise<InventoryResult> {
  const r = await guardedInventory(ports, priorLocal);
  if (r.status !== 'collected') return r;
  const c = classifyInventory(r.local, r.legacy, r.separation);
  const names = c.blocking.map((b) => (b.listing === 'legacy-temp' ? `${LEGACY_TEMP_MARK}${b.name}` : b.name));
  return { status: 'collected', names, acknowledged: c.acknowledged, blocking: c.blocking, separation: r.separation };
}

/** 005B.3F.3D: plain-words description of the blocking names of an inventory (stop text and stage E). */
export function describeBlocking(inv: InventoryResult): string {
  if (inv.status !== 'collected') return '';
  const by = new Map<NameClass, number>();
  for (const b of inv.blocking ?? []) by.set(b.cls, (by.get(b.cls) ?? 0) + 1);
  return [...by.entries()].map(([cls, n]) => `${n} x ${cls}: ${classReason(cls)}`).join('; ');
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
    type Item = { base?: string; container?: string; rel?: string; declared?: boolean };
    type Local = { fixtures?: { left?: Item[]; runLeft?: Item[] }; exitCode?: number };
    let local: Local | null;
    try {
      local = JSON.parse(fs.readFileSync(path.join(outputRoot, r, 'local-detail.json'), 'utf8')) as Local;
    } catch {
      local = null;
    }
    const ledgered = readLedgerBases(path.join(outputRoot, r, 'ledger.jsonl'));
    for (const name of ledgered) {
      if (!present.includes(name)) continue;
      const bare = name.startsWith(LEGACY_TEMP_MARK) ? name.slice(LEGACY_TEMP_MARK.length) : name;
      const items = [...(local?.fixtures?.left ?? []), ...(local?.fixtures?.runLeft ?? [])].filter((l) => l.base === bare || l.container === bare);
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
      if (e.event === 'base-intent' && typeof e.base === 'string') {
        out.add(e.base);
        out.add(`${LEGACY_TEMP_MARK}${e.base}`); // a 005B.3E run's base, now listed with the legacy mark
      }
      if (e.event === 'container-intent' && typeof (e as { container?: unknown }).container === 'string') out.add((e as { container: string }).container);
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
      const inv = await localFixtureInventory();
      expect(inv.status === 'collected', `the fixture inventory could not be collected (${inv.status === 'unavailable' ? inv.reason : inv.status}): nothing can be concluded`);
      const left = inv.names;
      const ledgered = unfinishedBasesFromLedgers(OUTPUT_ROOT, path.basename(ctx.runDir));
      const ack = inv.status === 'collected' ? (inv.acknowledged ?? []) : [];
      // 005B.3F.3D: three separate accounts; stage E creates nothing, so no entry is ever this run's.
      ctx.note(`blocking %LOCALAPPDATA%\\br-s3-* and legacy %TEMP%\\br-s3-* entries: ${left.length}${left.length > 0 ? ` (${left.join(', ')}; ${describeBlocking(inv)})` : ''}`);
      if (inv.status === 'collected' && inv.separation !== undefined && !inv.separation.separated) ctx.note(`legacy %TEMP% location: ${inv.separation.reason}`);
      ctx.note(`acknowledged historical regression names (legacy %TEMP% listing, not blocking): ${ack.length}${ack.length > 0 ? ` (${ack.join(', ')}): ${ACKNOWLEDGED_WORDING}` : ''}`);
      ctx.note('current-run objects: none (stage E creates nothing)');
      // Earlier runs' objects: reported, never claimed by this run, never adopted or removed.
      for (const c of classifyLeftovers(left, OUTPUT_ROOT, path.basename(ctx.runDir))) ctx.note(`${c.name}: ${c.account === 'declared' ? `recorded by earlier run ${c.run} as declared preserved helper output (exit 6): keep it until the Architect has reviewed that run` : c.account === 'left' ? `recorded by earlier run ${c.run} as left in place` : 'not recorded by any run in this output folder (unrelated or unknown origin; never touched)'}`);
      ctx.note(`bases recorded by earlier runs without a complete cleanup: ${ledgered.length}${ledgered.length > 0 ? ` (${ledgered.join(', ')})` : ''}`);
      expect(left.length === 0, 'blocking fixture folders are present under %LOCALAPPDATA% or %TEMP% (listed above; none belongs to this stage E run): do not remove anything before the Architect has reviewed the run that left it; then follow the guide, stage E, "Manual removal"');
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
