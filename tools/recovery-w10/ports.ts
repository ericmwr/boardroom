/**
 * The read-only ports of the W10 recovery diagnostic (Assignment 005B.3F.4D).
 *
 * Every observation the diagnostic makes goes through this interface, so
 * the cloud tests drive the exact logic with synthetic, in-memory evidence
 * (test/s3/s40-recovery-diagnostic.test.ts) and only the Windows command
 * supplies real ports (windows-ports.ts).
 *
 * There is deliberately no port that can create, write, append, rename,
 * remove, change a permission, an owner or an attribute, take a lock or
 * start a helper: the diagnostic cannot express a mutation (assignment
 * section 5). `readdir` exists for the three guarded listings R1-3, R1-5
 * and R1-7 only; `listing.ts` is its only caller.
 */
import type { AttributeFact, SecurityFact, StatFact } from '../../test/native-s3/support/boundary.ts';
import type { TokenInfo } from '../../src/readiness/sddl.ts';

export interface RecoveryPorts {
  /** Always 'win32' for the real command; tests use 'win32' path semantics with in-memory facts. */
  platform: 'win32';
  /** One environment variable of this process (LOCALAPPDATA only), case-insensitive. */
  env(name: string): string | undefined;
  /** The Local folder from the known-folder API (independent of LOCALAPPDATA); null when it cannot be read. */
  knownLocal(): Promise<string | null>;
  /** Detection 1: Node lstat of the path itself (never follows a final link). Throws an error with a code. */
  lstat(p: string): StatFact;
  /** The real path (only for folders that already passed both detections). */
  realpath(p: string): string;
  /** Detection 2: one read-only probe run, root to leaf (attributes only). */
  attributes(paths: readonly string[]): Promise<(AttributeFact | null)[]>;
  /** One read-only probe run reading owner and access list of each path (directories only). */
  security(paths: readonly string[]): Promise<(SecurityFact | null)[]>;
  /** The current process token from a read-only probe run; null when it cannot be read. */
  token(): Promise<TokenInfo | null>;
  /** One non-recursive listing of a folder's names (guarded callers only). */
  readdir(p: string): string[];
  /** Whole content of one plain file, refused (EFBIG) when larger than maxBytes. */
  readFile(p: string, maxBytes: number): string;
}
