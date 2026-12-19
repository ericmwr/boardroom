/**
 * Types for the offline provider-readiness diagnostic (Assignment 004B,
 * 003B proposal step 1).
 *
 * Nothing in this module family starts a provider executable, signs in,
 * sends a model request or reads a credential value. Every fact carries a
 * basis so that confirmed, inferred and unavailable information stay apart.
 */

export type ReadinessProvider = 'codex' | 'claude' | 'grok';

export const READINESS_PROVIDERS: readonly ReadinessProvider[] = ['codex', 'claude', 'grok'];

/** How a fact was established. */
export type Basis = 'confirmed' | 'inferred' | 'unavailable';

export interface Fact<T> {
  value: T | null;
  basis: Basis;
  /** Where the value came from (a method, never a secret). */
  source: string;
}

export function fact<T>(value: T | null, basis: Basis, source: string): Fact<T> {
  return { value, basis, source };
}

export function unavailable<T>(source: string): Fact<T> {
  return { value: null, basis: 'unavailable', source };
}

// ---------------------------------------------------------------------------
// Executable discovery
// ---------------------------------------------------------------------------

/**
 * native-exe / native-binary are the only kinds Boardroom could start without
 * a shell. Everything else is reported and never used.
 */
export type CandidateKind =
  | 'native-exe'
  | 'native-binary'
  | 'cmd-launcher'
  | 'ps1-launcher'
  | 'bat-launcher'
  | 'node-script'
  | 'script-launcher'
  | 'redirect-shim'
  | 'unknown';

export type CandidateSource = 'explicit' | 'path' | 'launcher-target' | 'known-location';

export type InstallMethod = 'npm' | 'native-installer' | 'winget' | 'grok-installer' | 'explicit' | 'unknown';

export interface SignatureInfo {
  /** Get-AuthenticodeSignature Status (Valid, NotSigned, HashMismatch, ...), or null when unavailable. */
  status: string | null;
  /** Signer common name (organization), never a personal identity. */
  publisher: string | null;
  timestamped: boolean | null;
  basis: Basis;
  source: string;
}

export interface FileMetadata {
  companyName: string | null;
  productName: string | null;
  fileVersion: string | null;
  productVersion: string | null;
  originalFilename: string | null;
}

export interface ExecutableCandidate {
  /** Absolute path as found (sanitized only when the report is written). */
  path: string;
  /** De-duplication key: real path, lower-cased on Windows. */
  canonical: string;
  sources: CandidateSource[];
  /** Human-readable reasons the candidate was considered (for example "PATH entry 2"). */
  locations: string[];
  kind: CandidateKind;
  /** True only for native executables that need no shell. */
  usable: boolean;
  installMethod: InstallMethod;
  sizeBytes: number | null;
  modified: string | null;
  /** Launcher candidates: the target the launcher points at, when it could be read. */
  launcherTarget: string | null;
  signature: SignatureInfo;
  version: Fact<string>;
  fileMetadata: FileMetadata | null;
  /**
   * Content identity (SHA-256 of the file bytes), computed for native
   * candidates only. Independent of the publisher check: a hash identifies
   * content, it does not say who made it or whether it may run.
   */
  identity: ExecutableIdentity | null;
  /** Always false: discovery never runs a candidate. */
  executed: false;
}

// ---------------------------------------------------------------------------
// Executable content identity and execution authorization (C7, F-010)
// ---------------------------------------------------------------------------

export type IdentityStatus = 'COMPUTED' | 'MISSING' | 'NOT_A_REGULAR_FILE' | 'UNREADABLE' | 'CHANGED_DURING_READ';

export interface ExecutableIdentity {
  status: IdentityStatus;
  /**
   * Full SHA-256 (64 hex characters). Kept in memory for comparison only;
   * sanitized reports carry sha256Prefix instead (see tools/readiness/report.ts).
   */
  sha256: string | null;
  /** First 16 hex characters, for reports. */
  sha256Prefix: string | null;
  sizeBytes: number | null;
  /** Last-modified time in milliseconds since the epoch, observed while hashing. */
  modifiedMs: number | null;
  reason: string;
}

/** An execution identity approved by a reviewed, separately authorized change. */
export interface ApprovedExecutableIdentity {
  provider: ReadinessProvider;
  /** Full SHA-256, lower-case hex. */
  sha256: string;
  publisher: string;
  version: string;
  /** The assignment that approved it (for the audit trail). */
  approvedIn: string;
}

export type IdentityApproval = 'NO_APPROVED_IDENTITY' | 'MATCHES_APPROVED_IDENTITY' | 'DIFFERS_FROM_APPROVED_IDENTITY' | 'NOT_APPLICABLE';

export interface ExecutionAuthorization {
  approval: IdentityApproval;
  /**
   * Always false. Discovery, publisher verification and content identity
   * never grant authority to run a provider (F-010). A future, separately
   * authorized launch path must compare the full hash immediately before
   * execution (verifyIdentityBeforeExecution) and hold its own authorization.
   */
  executionAuthorized: false;
  reason: string;
}

export type ExecutableStatus =
  | 'NOT_FOUND'
  | 'LAUNCHER_ONLY'
  | 'UNSUPPORTED'
  | 'AMBIGUOUS'
  | 'EXPLICIT_INVALID'
  | 'NATIVE_REJECTED'
  | 'NATIVE_UNVERIFIED'
  | 'NATIVE_VERIFIED';

export interface ExecutableAssessment {
  provider: ReadinessProvider;
  status: ExecutableStatus;
  /** The selected native executable (absolute path), or null. */
  selected: string | null;
  selectionReason: string;
  candidates: ExecutableCandidate[];
  /** PATH matches in search order (what a terminal would find first). */
  pathMatches: string[];
  conflicts: string[];
  /** Identity of the selected executable (null when nothing is selected). */
  identity: ExecutableIdentity | null;
  authorization: ExecutionAuthorization;
}

// ---------------------------------------------------------------------------
// Dedicated provider homes
// ---------------------------------------------------------------------------

export type HomeStatus = 'ABSENT' | 'EMPTY' | 'INITIALIZED' | 'MODIFIED' | 'FOREIGN' | 'INVALID' | 'UNAVAILABLE';

export type TemplateFileState = 'absent' | 'matches' | 'differs' | 'not-a-regular-file' | 'not-inspected';

/**
 * Ownership marker validation (F-008). The marker is an organizational
 * safeguard, not a security boundary: anyone who can write the directory can
 * write a valid marker.
 */
export type MarkerState = 'absent' | 'valid' | 'malformed' | 'conflicting' | 'unsupported-version' | 'template-set-mismatch' | 'not-inspected';

export interface HomeAssessment {
  provider: ReadinessProvider;
  homeVariable: string;
  path: string | null;
  status: HomeStatus;
  reason: string;
  markerPresent: boolean;
  marker: { state: MarkerState; reason: string };
  templateFiles: { name: string; state: TemplateFileState }[];
  /** Entries other than Boardroom's own files. Count only: names and contents are never reported. */
  otherEntryCount: number | null;
}

export type RootStatus = 'OK' | 'INVALID' | 'UNAVAILABLE';

export interface ProvidersRootInfo {
  path: string | null;
  source: 'default' | 'override';
  status: RootStatus;
  reason: string;
  exists: boolean;
  /** Directories that initialization would have to create above the provider homes, outermost first. */
  missingAncestors: string[];
}

// ---------------------------------------------------------------------------
// Working-directory isolation (C8)
// ---------------------------------------------------------------------------

export type WorkDirStatus = 'ABSENT' | 'EMPTY' | 'NOT_EMPTY' | 'INVALID' | 'UNAVAILABLE';

/**
 * NO_CONTAMINATION_FOUND is the best offline result. It never means that the
 * provider is isolated: loaders, cloud-synchronized skills, connectors and
 * hooks can only be checked empirically, in a later authorized step.
 */
export type IsolationStatus = 'NO_CONTAMINATION_FOUND' | 'UNCERTAIN' | 'CONTAMINATED' | 'UNAVAILABLE';

export interface AncestorFinding {
  /** The directory inspected (sanitized when written). */
  directory: string;
  /** The instruction or configuration name found there (presence only; never opened). */
  name: string;
  entryType: 'file' | 'directory' | 'link' | 'other' | 'unknown';
  /**
   * contamination: an instruction or configuration entry a provider may load from a parent folder.
   * personal-home: a provider's personal home folder in the user profile; expected, but isolation from it is unproven.
   * inaccessible: presence could not be established.
   */
  classification: 'contamination' | 'personal-home' | 'inaccessible';
  providers: ReadinessProvider[];
  note: string;
}

export interface WorkingDirectoryReport {
  path: string | null;
  status: WorkDirStatus;
  reason: string;
  /** Entries inside the working directory (count only; names never reported). */
  entryCount: number | null;
  /** Names checked in every ancestor. */
  namesChecked: string[];
  ancestorsInspected: number;
  findings: AncestorFinding[];
  isolation: IsolationStatus;
  isolationReason: string;
  limitations: string[];
}

// ---------------------------------------------------------------------------
// Billing environment (names only)
// ---------------------------------------------------------------------------

export type BillingEnvStatus = 'CLEAR' | 'CONFLICT';

export interface BillingEnvironment {
  provider: ReadinessProvider;
  status: BillingEnvStatus;
  /** Names present in this environment that the M0A billing guard treats as blocking for this provider. */
  blockingNames: string[];
  /** The provider's home variable is set globally (informational). */
  homeVariableSetGlobally: boolean;
  notes: string[];
  valuesRead: false;
}

// ---------------------------------------------------------------------------
// Per-provider readiness
// ---------------------------------------------------------------------------

export type ProviderReadiness = 'UNAVAILABLE' | 'BLOCKED' | 'PREREQUISITES_MISSING' | 'READY_FOR_PROVIDER_COMMAND_CHECKS';

/** The six verification stages (C5). Only stages 1 to 3 can ever be completed offline. */
export type StageId = 'executable-discovery' | 'executable-identity' | 'configuration-isolation' | 'authentication' | 'billing-subscription' | 'live-m0b';

export type StageStatus = 'COMPLETE_OFFLINE' | 'INCOMPLETE' | 'BLOCKED' | 'NOT_VERIFIED' | 'NOT_AUTHORIZED';

export interface StageReport {
  number: 1 | 2 | 3 | 4 | 5 | 6;
  id: StageId;
  name: string;
  status: StageStatus;
  /** What this tool checked locally for the stage. */
  checkedOffline: string;
  /** What remains, and who or what establishes it. */
  remaining: string;
}

export interface ProviderReport {
  provider: ReadinessProvider;
  displayName: string;
  readiness: ProviderReadiness;
  readinessReason: string;
  executable: ExecutableAssessment;
  home: HomeAssessment;
  billing: BillingEnvironment;
  missingPrerequisites: string[];
  /** Six-stage verification table (C5). */
  stages: StageReport[];
  nextActions: string[];
  unverifiedAssumptions: string[];
  /** Fixed: discovery can never establish these. */
  authentication: 'NOT_VERIFIED';
  subscriptionEligibility: 'NOT_VERIFIED';
  billingBehaviour: 'NOT_VERIFIED';
  liveVerification: 'NOT_AUTHORIZED';
}

// ---------------------------------------------------------------------------
// Environment readiness
// ---------------------------------------------------------------------------

export interface EnvFinding {
  name: string;
  provider: ReadinessProvider | null;
  category: 'credential-or-routing' | 'provider-home' | 'provider-specific' | 'grok-compat-override' | 'proxy';
  effect: string;
}

export interface GitCandidate {
  path: string;
  version: Fact<string>;
  executed: false;
}

export interface EnvironmentReport {
  platform: string;
  osRelease: Fact<string>;
  windowsBuild: Fact<string>;
  windowsDisplayVersion: Fact<string>;
  windowsEdition: Fact<string>;
  osArchitecture: Fact<string>;
  nodeArchitecture: Fact<string>;
  smartAppControl: Fact<string>;
  elevated: Fact<boolean>;
  git: { status: 'FOUND' | 'NOT_FOUND'; candidates: GitCandidate[] };
  claudeManagedSettings: Fact<'present' | 'absent'>;
  anthropicProfilesDirectory: Fact<'present' | 'absent'>;
  /** Personal provider configuration locations: presence only, never read, never copied. */
  personalConfigurations: { label: string; path: string; present: boolean }[];
  envFindings: EnvFinding[];
  providersRoot: ProvidersRootInfo;
  workingDirectory: WorkingDirectoryReport;
  probe: { name: string; ran: boolean; error: string | null };
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

export type InitAction = 'create-directory' | 'create-file' | 'keep' | 'skip';

export interface InitStep {
  action: InitAction;
  path: string;
  /** null = shared Boardroom folders (root, working directory). */
  provider: ReadinessProvider | null;
  reason: string;
  /** For create-file: the template written (identifier only). */
  template?: string;
  bytes?: number;
  /** Short content hash (16 hex characters) of the file to be written. */
  contentHash?: string;
}

/**
 * A directory condition recorded when the plan is made and re-checked
 * immediately before any write (F-009). Internal: never written to a report.
 */
export interface DirectoryPrecondition {
  path: string;
  state: 'absent' | 'directory';
  /** Device and file identity ("dev:ino") of an existing directory. */
  identity: string | null;
  /** Exact entry names expected (Boardroom-owned directories), or null when only the targets must stay absent. */
  entries: string[] | null;
  /** Short hash of the marker file content when the plan relies on an existing marker. */
  markerHash: string | null;
  provider: ReadinessProvider | null;
}

export interface InitPlan {
  root: ProvidersRootInfo;
  steps: InitStep[];
  /** Providers for which nothing will be written, with the reason. */
  blocked: { provider: ReadinessProvider | null; reason: string }[];
  /** Internal; stripped from reports. */
  preconditions: DirectoryPrecondition[];
}

export type InitStepOutcome = 'created' | 'already-exists' | 'kept' | 'skipped' | 'failed' | 'not-attempted';

export interface InitResult {
  /** Revalidation before the first write (F-009). When it fails nothing is written. */
  preflight: { ok: boolean; problems: string[] };
  steps: (InitStep & { outcome: InitStepOutcome; detail: string })[];
  created: number;
  failed: number;
}

export interface ReadinessAssessment {
  environment: EnvironmentReport;
  providers: ProviderReport[];
  initPlan: InitPlan;
}
