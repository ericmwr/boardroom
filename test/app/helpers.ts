/**
 * Shared helpers for the M1 application tests (Assignment 006A).
 * Each test uses its own isolated database: ':memory:' or a file in its own
 * temporary folder (prefix br-m1t-), removed file by file afterwards.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Coordinator, type CoordinatorOptions, type CommandResult } from '../../src/app/coordinator.ts';
import { openDatabase, type Db } from '../../src/app/db.ts';
import type { ProviderAdapter, ProviderId } from '../../src/app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters, type SimBehavior, type SimulationControl } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';

export interface World {
  db: Db;
  coord: Coordinator;
  control: SimulationControl;
  channelId: string;
}

let counter = 0;
export function rid(prefix = 'req'): string {
  counter++;
  return `${prefix}-${process.pid}-${counter}-${Math.random().toString(36).slice(2, 10)}`;
}

export function makeWorld(opts: {
  db?: Db;
  faults?: Record<number, SimBehavior>;
  delayMs?: number;
  lateMs?: number;
  adapters?: Partial<Record<ProviderId, ProviderAdapter>>;
  coordinator?: Partial<Omit<CoordinatorOptions, 'db' | 'adapters'>>;
  channelName?: string;
} = {}): World {
  const db = opts.db ?? openDatabase(':memory:');
  const control = newSimulationControl({ delayMs: opts.delayMs ?? 0, lateMs: opts.lateMs ?? 60 });
  for (const [t, b] of Object.entries(opts.faults ?? {})) control.faults.set(Number(t), b);
  const adapters = { ...simulatedAdapters(control), ...(opts.adapters ?? {}) } as Record<ProviderId, ProviderAdapter>;
  const coord = new Coordinator({ db, adapters, turnDeadlineMs: 500, ...(opts.coordinator ?? {}) });
  const name = opts.channelName ?? 'main';
  const existing = store.channelByName(db, name);
  const channelId = existing?.id ?? ok(coord.execute({ kind: 'create-channel', actor: 'human', name })).channelId!;
  return { db, coord, control, channelId };
}

export function ok(r: CommandResult): Extract<CommandResult, { ok: true }> {
  if (!r.ok) throw new Error(`command refused: ${r.code}: ${r.message}`);
  return r;
}

export function post(w: World, text: string, channelId = w.channelId): string {
  return ok(w.coord.execute({ kind: 'post-message', actor: 'human', requestId: rid(), channelId, text })).messageId!;
}

export function startCouncil(w: World, question = 'What should we decide?', contextMessageIds: string[] = [], requestId = rid()): CommandResult {
  return w.coord.execute({ kind: 'start-run', actor: 'human', requestId, channelId: w.channelId, mode: 'council', question, contextMessageIds });
}

export function startAsk(w: World, provider: ProviderId, question = 'One question?', contextMessageIds: string[] = [], requestId = rid()): CommandResult {
  return w.coord.execute({ kind: 'start-run', actor: 'human', requestId, channelId: w.channelId, mode: 'ask', provider, question, contextMessageIds });
}

export function eventTypes(w: World, runId: string): string[] {
  return store.events(w.db, runId).map((e) => e.type);
}

export function tick(ms = 0): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** A temporary folder owned by the test; only files the test names are removed. */
export function tempDb(): { file: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-m1t-'));
  const file = path.join(dir, 'boardroom-test.sqlite');
  return {
    file,
    cleanup: () => {
      for (const f of [file, `${file}-journal`, `${file}-wal`, `${file}-shm`]) if (fs.existsSync(f)) fs.unlinkSync(f);
      fs.rmdirSync(dir);
    },
  };
}
