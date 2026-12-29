/**
 * What the X0 cases need from the operating system (Assignment 016C). The case
 * bodies are written once: on Windows they run on the real parts
 * (native-world.ts), in the cloud on simulated ones, and every report line
 * carries `kind`, so simulated evidence is never reported as Windows evidence.
 */
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import type { SourceFs } from '../../../src/projects/source.ts';
import type { AttributeSource } from '../../../src/projects/windows-lister.ts';
import type { LockProvider } from '../../../src/workroot/writer-lock.ts';
import type { AttemptBase } from '../../native-attempts/support/base.ts';

export interface World {
  kind: 'native' | 'simulated';
  base: AttemptBase;
  /** The path to use for a fixture path; the same on Windows. */
  use(fixturePath: string): string;
  /** Back from a used path to the name below the case base. */
  rel(used: string): string;
  /** Fixture profile and Local folder: the case base stands in for %LOCALAPPDATA%. Never the real ones. */
  env: Record<string, string>;
  homeDir: string;
  probe: MetadataProbe;
  lock(): LockProvider;
  realpath?: (p: string) => string;
  /** Path rules and attribute source of the production reading code. */
  platform: NodeJS.Platform;
  attributes(): AttributeSource;
  sourceFs: SourceFs;
  /** Opens a file so that nobody else can. Returns the release. */
  hold(p: string): () => void;
  /** Marks this run's own file as not on this PC; false when the system does not keep the mark. */
  markOnlineOnly(p: string): boolean;
  /** Removes a folder link itself, never its target. */
  removeFolderLink(p: string): void;
  /** Permissions read independently of the storage code: the private inherited form? */
  inheritsPrivate(p: string, type: 'directory' | 'file'): Promise<boolean>;
}

/** Builds the world of one case: a private Boardroom folder directly in the case base, and nothing else. */
export type OpenWorld = (base: AttemptBase) => Promise<World>;
