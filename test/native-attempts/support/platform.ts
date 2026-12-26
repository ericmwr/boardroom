/**
 * What the case bodies need from the operating system (Assignment 010D). The
 * bodies are written once. On Windows they run on `native-platform.ts`; in the
 * cloud the same bodies are rehearsed on a simulated platform
 * (test/attempts/native-rehearsal/). `kind` labels every report line, so
 * simulated evidence is never reported as Windows evidence.
 */
import type { AttemptFs, AttemptHooks } from '../../../src/attempts/root.ts';
import type { HarnessContext } from '../../../src/m0/spawn-attempt.ts';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import type { TokenInfo } from '../../../src/readiness/sddl.ts';
import type { RemovePorts } from '../../native-s3/support/cleanup.ts';
import type { AttemptBase } from './base.ts';

export type EvidenceKind = 'native' | 'simulated';

export interface SecurityRead {
  token: TokenInfo | null;
  /** Per path, in order; null when the entry could not be read. */
  entries: ({ sddl: string | null; attributes: number | null } | null)[];
}

export interface ProcessLook {
  state: 'alive' | 'ended' | 'unknown';
  /** Creation time as a decimal string, when alive. */
  created: string | null;
  /** The same as Unix milliseconds, where the platform can tell. */
  createdMs: number | null;
}

export interface Platform {
  readonly kind: EvidenceKind;
  readonly workRoot: string;
  /** The fixture environment: work-root and journal rules are evaluated against it, never against the real profile. */
  readonly env: Readonly<Record<string, string>>;
  readonly homeDir: string;
  /** A path Node and a child process can use. */
  host(p: string): string;
  readonly fs: AttemptFs;
  readonly probe: MetadataProbe;
  readonly workRootIo: NonNullable<AttemptHooks['workRootIo']>;
  readonly writerPresence: NonNullable<AttemptHooks['writerPresence']>;
  /** Launcher and process inspection. Native: empty, so the harness uses its pinned production launcher. */
  readonly harness: Pick<HarnessContext, 'containment' | 'terminateDeps'>;
  /** What the launcher must call itself. */
  readonly launcherVariant: string;
  readonly removePorts: RemovePorts;
  security(items: readonly { path: string; file: boolean }[]): Promise<SecurityRead>;
  /** Read-only look at a process this run started. */
  look(pid: number): Promise<ProcessLook>;
  /** Opens a file so that nobody else can open it. Returns the release. */
  lock(p: string): () => void;
  /** Opens a file the ordinary way (others may read, write and delete). */
  hold(p: string): () => void;
  /**
   * Requests a deletion that completes only when the last handle is closed
   * (delete-on-close). The caller holds another handle, so the name stays,
   * marked for deletion, wherever the system still works that way.
   */
  deleteOnClose(p: string): void;
  /** Production readiness of the fixture work root, as one sentence of fixed words. */
  explain(): Promise<string>;
  /** Deadline of the attempt that is meant to time out. */
  readonly shortDeadlineMs: number;
  /** Command line of the crash child on this platform: script, and the platform part of its request. */
  readonly child: { script: string; spec: unknown };
}

/** Prepares one case: the fixture world and a work root made by the production creation transaction. */
export type OpenPlatform = (base: AttemptBase) => Promise<Platform>;
