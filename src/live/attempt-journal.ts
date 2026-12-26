/**
 * The private attempt journal (Assignment 011A): `state\attempts.jsonl` in the
 * folder that also holds the work-root journal, under the same chain rules
 * (contract J). The work-root journal is never opened, written or replaced
 * here, and the two never share a lock.
 *
 * One Boardroom process at a time holds it. The file is created exclusively
 * and only when it does not exist; an existing one is used only if it passes
 * contract J. Its identity is remembered: a replaced file refuses every
 * further launch. It is never truncated, repaired or removed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AttemptRegistry } from '../m0/attempt-registry.ts';
import type { EnvView } from '../readiness/env-access.ts';
import { observeJournalChain } from '../readiness/journal-evidence.ts';
import type { MetadataProbe } from '../readiness/metadata-probe.ts';
import { fileIdentityFromStats } from '../workroot/file-identity.ts';
import { type JournalLocation, productionJournalLocation } from '../workroot/journal-location.ts';
import { type FileIdentity, identityEquals, sha256Hex } from '../workroot/journal-schema.ts';
import { type LockProvider, NamedPipeAttemptLock, UnavailableWriterLock } from '../workroot/writer-lock.ts';

export const ATTEMPT_JOURNAL_FILE = 'attempts.jsonl';

export interface AttemptJournalInputs {
  platform: NodeJS.Platform;
  env: EnvView;
  homeDir: string;
  probe: MetadataProbe;
  /** Test only: replaces the named pipe. */
  lock?: (userSidDigest: string) => LockProvider;
}

export type AttemptJournalResult = { ok: true; registry: AttemptRegistry } | { ok: false; reason: string };

export class AttemptJournal {
  readonly #i: AttemptJournalInputs;
  #release: (() => Promise<void>) | null = null;
  #open: { file: string; identity: FileIdentity; registry: AttemptRegistry } | null = null;

  constructor(i: AttemptJournalInputs) {
    this.#i = i;
  }

  /** The registry once open() has succeeded. */
  get registry(): AttemptRegistry | null {
    return this.#open?.registry ?? null;
  }

  /** Verifies the chain now; the first success takes the lock and replays (or creates) the journal. */
  async open(): Promise<AttemptJournalResult> {
    const no = (reason: string): AttemptJournalResult => ({ ok: false, reason });
    const loc = this.#location();
    if (loc === null) return no('attempt-journal-location');
    const seen = await observeJournalChain(this.#i.probe, loc);
    if (seen === null || seen.token === null) return no('attempt-journal-probe-failed');
    if (seen.verdict.evidence.status !== 'holds' || !seen.verdict.stateDirVerified) return no('attempt-journal-not-private');
    if (this.#open !== null) return this.unchanged() ? { ok: true, registry: this.#open.registry } : no('attempt-journal-replaced');

    if (this.#release === null) {
      const digest = sha256Hex(seen.token.userSid);
      const lock = this.#i.lock?.(digest) ?? (process.platform === 'win32' ? new NamedPipeAttemptLock(digest) : new UnavailableWriterLock('not-a-windows-host'));
      const got = await lock.tryAcquire();
      if (got.kind === 'busy') return no('attempt-journal-in-use');
      if (got.kind !== 'acquired') return no('attempt-journal-lock-failed');
      this.#release = got.release;
    }
    if (seen.verdict.file === 'absent') {
      try {
        const fd = fs.openSync(loc.file, 'wx');
        fs.closeSync(fd);
      } catch {
        return no('attempt-journal-not-created');
      }
      const again = await observeJournalChain(this.#i.probe, loc);
      if (again?.verdict.evidence.status !== 'holds' || again.verdict.file !== 'present') return no('attempt-journal-not-private');
    } else if (seen.verdict.file !== 'present') return no('attempt-journal-not-private');

    const before = identityOf(loc.file);
    if (before === null) return no('attempt-journal-replaced');
    const { registry } = AttemptRegistry.recover(loc.file);
    this.#open = { file: loc.file, identity: before, registry };
    return this.unchanged() ? { ok: true, registry } : no('attempt-journal-replaced');
  }

  /** Synchronous: the journal is still the file that was verified. */
  unchanged(): boolean {
    if (this.#open === null) return false;
    const now = identityOf(this.#open.file);
    return now !== null && identityEquals(now, this.#open.identity);
  }

  async close(): Promise<void> {
    const release = this.#release;
    this.#release = null;
    this.#open = null;
    await release?.();
  }

  #location(): JournalLocation | null {
    const l = productionJournalLocation(this.#i.platform, (n) => this.#i.env.get(n), this.#i.homeDir);
    return l.ok ? { ...l.location, file: path.join(l.location.stateDir, ATTEMPT_JOURNAL_FILE) } : null;
  }
}

function identityOf(file: string): FileIdentity | null {
  try {
    const st = fs.lstatSync(file, { bigint: true });
    return st.isFile() && st.nlink === 1n ? fileIdentityFromStats(st) : null;
  } catch {
    return null;
  }
}
