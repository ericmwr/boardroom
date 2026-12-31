/** One investigation through the real gate, launcher path, isolation, harness and Reader; Windows, Claude Code and Eric's approval are simulated (016D-1). */
import fs from 'node:fs';
import path from 'node:path';
import { type Db, openDatabase } from '../../src/app/db.ts';
import type { InvestigationLimits } from '../../src/investigation/limits.ts';
import { ledger, type LedgerCall, type InvestigationRow } from '../../src/investigation/records.ts';
import { prepareApproval, type RunningInvestigation, startInvestigation } from '../../src/investigation/runner.ts';
import { ClaudeInvestigationLauncher } from '../../src/live/investigation-adapter.ts';
import type { InvestigationAuthorizations } from '../../src/live/investigation-policy.ts';
import type { SnapshotStore } from '../../src/projects/snapshot-store.ts';
import { liveWorld, type LiveWorld, MODEL, service } from '../live/support.ts';
import { REPO_ROOT } from '../m0a/helpers.ts';
import { activeProject, FILES, given, projectId, storeOf } from './support.ts';

export const INVESTIGATOR = path.join(REPO_ROOT, 'test', 'fixtures', 'simulated-investigator.mjs');
/** Synthetic: the repository's own value is checked in IN-46. */
export const PERMITTED: InvestigationAuthorizations = { claude: { decidedOn: '2026-12-31', model: MODEL, experiment: 'X1', launches: 2, markerSearches: 1 }, codex: null, grok: null };

export interface Note { step?: number; status?: number; text?: string; isError?: boolean | null; wrong?: number; discover?: number; args?: string[]; stdin?: string; cwd?: string; envNames?: string[]; temp?: string; pid?: number; home?: string }
export interface World {
  w: LiveWorld;
  db: Db;
  store: SnapshotStore;
  project: string;
  live: ReturnType<typeof service>;
  launcher: () => ClaudeInvestigationLauncher;
  start: (o?: { limits?: InvestigationLimits; toolCheckMs?: number; question?: string }) => Promise<RunningInvestigation>;
  /** Everything the simulated program noted, over all starts. */
  notes: () => Note[];
  calls: (id: string) => LedgerCall[];
  close: () => Promise<void>;
}

export async function world(name: string, plan: Record<string, unknown>, o: { files?: Record<string, string>; permitted?: InvestigationAuthorizations; hooks?: Parameters<typeof service>[2] } = {}): Promise<World> {
  const w = await liveWorld(`inv-${name}`);
  Object.assign(w.plan, { program: INVESTIGATOR }, plan);
  const db = openDatabase(':memory:');
  const project = projectId();
  activeProject(db, project);
  given(db, project);
  const store = storeOf(o.files ?? FILES, { project });
  const live = service(w, db, o.hooks);
  const launcher = (): ClaudeInvestigationLauncher => new ClaudeInvestigationLauncher(live.claude.gate, o.permitted ?? PERMITTED);
  return {
    w, db, store, project, live, launcher,
    start: (s = {}) => {
      const facts = { store, projectId: project, projectName: 'Bakery', snapshotNumber: 1, question: s.question ?? 'How many trays are needed?', launcher: launcher(), ...(s.limits !== undefined ? { limits: s.limits } : {}), ...(s.toolCheckMs !== undefined ? { toolCheckMs: s.toolCheckMs } : {}) };
      return startInvestigation({ ...facts, db, approvedText: prepareApproval(facts) });
    },
    notes: () => w.launches() as unknown as Note[],
    calls: (id) => ledger(db, id),
    close: async () => {
      await live.close();
      store.close();
      db.close();
    },
  };
}
export const evidence = (r: InvestigationRow): any => JSON.parse(r.evidence!);
/** A process that has ended; a zombie only waits for the container's init process. */
export const alive = (pid: number): boolean => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat[stat.lastIndexOf(')') + 2] !== 'Z';
  } catch {
    return false;
  }
};
export const until = async (f: () => boolean, ms = 8000): Promise<void> => {
  for (const t = Date.now(); !f(); await new Promise((r) => setTimeout(r, 15))) if (Date.now() - t > ms) throw new Error('timed out waiting');
};
