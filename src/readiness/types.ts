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

/** UNVERIFIED (005B.2C, A-019-03): the home or a folder above it could not be cleared by every reparse-point detection, so nothing inside it was inspected. A missing prerequisite, not a block. */
export type HomeStatus = 'ABSENT' | 'EMPTY' | 'INITIALIZED' | 'MODIFIED' | 'FOREIGN' | 'INVALID' | 'UNAVAILABLE' | 'UNVERIFIED';

export type TemplateFileState = 'absent' | 'matches' | 'differs' | 'not-a-regular-file' | 'not-inspected';

/**
 * Ownership marker validation (F-008). The marker is an organizational
 * safeguard, not a security boundary: anyone who can write the directory can
 * write a valid marker.
 */
/** present-not-read (005B.2C, A-019-02): a file with the marker's name exists, but without trusted ownership evidence its content is not read. */
export type MarkerState = 'absent' | 'valid' | 'malformed' | 'conflicting' | 'unsupported-version' | 'template-set-mismatch' | 'not-inspected' | 'present-not-read';

/**
 * Read-only contract D check of a dedicated home (005B.2B; ADR-007 section
 * 5.3, Architect decision I-3). NOT_PRIVATE blocks that provider; every
 * other result except PRIVATE and NOT_APPLICABLE is unresolved and prevents
 * the top readiness level. Boardroom never repairs a home's permissions.
 */
export interface HomePrivacyReport {
  privacy: import('./sddl.ts').HomePrivacy;
  reason: string;
  /** Contract D evaluation (principal classes only), or null when not evaluated. */
  contract: import('./sddl.ts').ContractResult | null;
}

export interface HomeAssessment {
  provider: ReadinessProvider;
  homeVariable: string;
  path: string | null;
  status: HomeStatus;
  reason: string;
  privacy: HomePrivacyReport;
  markerPresent: boolean;
  marker: { state: MarkerState; reason: string };
  templateFiles: { name: string; state: TemplateFileState }[];
  /** Entries other than Boardroom's own files. Count only: names and contents are never reported. */
  otherEntryCount: number | null;
}

/** UNVERIFIED (005B.2C): the providers root or a parent could not be cleared by every reparse-point detection. */
export type RootStatus = 'OK' | 'INVALID' | 'UNAVAILABLE' | 'UNVERIFIED';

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
// Runtime work root (005B.2B, step S2; ADR-007)
// ---------------------------------------------------------------------------

/**
 * ADR-007 section 3.3. Readiness mapping (Architect decision I-1):
 * NOT_CONFIGURED, ABSENT and UNCERTAIN are missing prerequisites (stage 3
 * INCOMPLETE); INCOMPLETE, EXISTS_NOT_OWNED, FOREIGN and INVALID block
 * (stage 3 BLOCKED); OK satisfies the work-root prerequisite only.
 */
export type WorkRootStatus = 'NOT_CONFIGURED' | 'ABSENT' | 'OK' | 'INCOMPLETE' | 'EXISTS_NOT_OWNED' | 'FOREIGN' | 'INVALID' | 'UNCERTAIN';

export type RuleId = 'V1' | 'V2' | 'V3' | 'V4' | 'V5' | 'V6' | 'V7' | 'V8' | 'V9' | 'V10' | 'V11' | 'V12';
export type RuleResult = 'PASS' | 'FAIL' | 'UNCERTAIN' | 'NOT_EVALUATED' | 'NOT_APPLICABLE';

export interface WorkRootRule {
  id: RuleId;
  result: RuleResult;
  detail: string;
}

export interface WorkRootAncestor {
  /** Display label relative to the work root, for example "<work-root>\\.." (never a full path). */
  label: string;
  /** Drive root of the chain. */
  driveRoot: boolean;
  /** Node lstat result: a link or junction is refused. */
  nodeLink: boolean;
  /** Probe attribute result: 'none', 'reparse-point', or 'unknown' when not read. */
  reparse: 'none' | 'reparse-point' | 'unknown';
  /** G9 verdict on this ancestor. */
  rights: import('./sddl.ts').AncestorRightsVerdict;
  /** Owner class (never a SID); informational (G9 does not cover implicit owner rights). */
  owner: string | null;
  findings: string[];
}

export interface WorkRootReport {
  configured: boolean;
  /** The configured path, exactly as given (reports show it as <work-root>). */
  path: string | null;
  status: WorkRootStatus;
  /** The deciding reason. */
  reason: string;
  /** V1 to V12, in order, with their results. */
  rules: WorkRootRule[];
  volume: { drive: string | null; driveType: string | null; driveFormat: string | null; basis: 'probe' | 'unavailable' | 'not-evaluated' };
  /** Existing ancestors from the parent up to the drive root. */
  ancestors: WorkRootAncestor[];
  exists: boolean | null;
  /** Entries inside an existing work root (count only; names never reported). */
  entryCount: number | null;
  marker: { state: MarkerState; reason: string };
  attempts: { state: 'absent' | 'directory' | 'link' | 'reparse-point' | 'not-a-directory' | 'not-inspected'; contract: import('./sddl.ts').ContractResult | null };
  /** Contract A on the work root (evaluated on an existing folder for evidence, RW-W07). */
  contractA: import('./sddl.ts').ContractResult | null;
  owner: import('./sddl.ts').OwnerVerdict;
  confidentiality: import('./sddl.ts').ConfidentialityVerdict;
  usability: import('./sddl.ts').UsabilityVerdict;
  /** I-2: true when the token is elevated (owner and access then UNCERTAIN, never OK). */
  elevated: boolean | null;
  /**
   * Evidence that Boardroom created the folder. 'journal' (S3.3, 005B.3D)
   * is set only by the trusted journal reader after a fully verified R6;
   * otherwise production is 'none' and an existing folder is never OK.
   * 'synthetic-test-only' appears only in confined test fixtures.
   */
  ownershipEvidence: 'none' | 'synthetic-test-only' | 'journal';
  limitations: string[];
}

// ---------------------------------------------------------------------------
// Working-directory isolation (C8; derived from the work root since 005B.2B)
// ---------------------------------------------------------------------------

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

/**
 * Since 005B.2B the working directory is the runtime work root (ADR-007):
 * providers will run in attempts\\a-<id> below it (step S5). Nothing is
 * derived from the providers root any more.
 */
export interface WorkingDirectoryReport {
  source: 'work-root';
  path: string | null;
  status: WorkRootStatus;
  reason: string;
  /** Entries inside the work root (count only; names never reported). */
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
  workRoot: WorkRootReport;
  /** Schema 4 (005B.3D): the work-root ownership journal, sanitized. */
  workRootJournal: WorkRootJournalReport;
  /** Schema 5 (009A): advisory only; never an input to any status. */
  s4Preview: S4PreviewReport;
  workingDirectory: WorkingDirectoryReport;
  probe: { name: string; ran: boolean; error: string | null };
}

// ---------------------------------------------------------------------------
// Work-root journal (schema 4, Assignment 005B.3D, S3.3)
// ---------------------------------------------------------------------------

/**
 * The sanitized journal section. It never carries a path, a username, a
 * SID, a full hash or digest, or any record content: only fixed codes,
 * counts, the first 8 hex characters of the sole live rootId and plain
 * sentences.
 */
export interface WorkRootJournalReport {
  /** 'evaluated' only on Windows with a configured, lexically valid --work-root and a probe answer. */
  evaluation: 'evaluated' | 'not-evaluated';
  /** Fixed label of the accepted location; never the expanded path. */
  location: '%LOCALAPPDATA%\\Boardroom\\state\\work-root.jsonl';
  /** Contract J over the journal's folder chain and file. */
  chain: { status: 'HOLDS' | 'FAILS' | 'UNCERTAIN' | 'NOT_EVALUATED'; reason: string };
  /** Journal trust state (ABSENT, TRUSTED, UNTRUSTED, UNCERTAIN, CORRUPT, TAIL_UNRESOLVED), or NOT_READ. */
  trust: 'ABSENT' | 'TRUSTED' | 'UNTRUSTED' | 'UNCERTAIN' | 'CORRUPT' | 'TAIL_UNRESOLVED' | 'NOT_READ';
  /** Why the journal is not TRUSTED: a fixed code, or null. */
  trustReason: string | null;
  /** Valid, terminated records (null when not read). */
  recordCount: number | null;
  /** Tail class TC0 to TC3, or null. */
  tail: 'TC0' | 'TC1' | 'TC2' | 'TC3' | null;
  /** First 8 hex characters of the sole live rootId for this path, or null. */
  rootIdPrefix: string | null;
  /** The consistent-view outcome (G1 to G6). */
  view: { reason: string; rounds: number };
  /** Recovery classification for the configured path (section 7 table; R/D rows), or null when not classified. */
  recovery: { r: string; d: string | null; finding: string; status: string; readiness: string; continuation: string; verification: string; history: { refused: number; dangling: number } } | null;
  findings: string[];
  /** The safe next action. Never recommends deleting, renaming or changing a folder of unknown provenance. */
  nextAction: string;
}

// ---------------------------------------------------------------------------
// S4 preview (schema 5, Assignment 009A)
// ---------------------------------------------------------------------------

/**
 * Whether the real work root could be created under the PROPOSED rules
 * (s4-preview.ts). Advisory: it carries no authority and changes no other
 * field. Fixed codes and plain sentences only; never a path or a SID.
 */
export interface S4PreviewReport {
  authoritative: false;
  creationAuthorized: false;
  evaluation: 'evaluated' | 'not-evaluated';
  /** The accepted contract J, which stays in force. */
  currentChain: 'HOLDS' | 'FAILS' | 'UNCERTAIN' | 'NOT_EVALUATED';
  /** The proposed contract J (decision D-3). */
  proposedChain: { status: 'HOLDS' | 'FAILS' | 'UNCERTAIN' | 'NOT_EVALUATED'; reason: string };
  /** Creation rights of other principals on %LOCALAPPDATA% (PASS = none). */
  creationRights: 'PASS' | 'FAIL' | 'UNCERTAIN' | 'NOT_EVALUATED';
  /** %LOCALAPPDATA%\Boardroom: absent, acceptable as it is, or refused (never repaired). */
  boardroomFolder: 'absent' | 'private' | 'refused' | 'not-evaluated';
  feasibility: 'FEASIBLE_IF_APPROVED' | 'NOT_FEASIBLE' | 'UNDETERMINED' | 'NOT_EVALUATED';
  reasons: string[];
  /** What S4 would do; empty unless feasible. */
  steps: string[];
  decisionsNeeded: string[];
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

export type InitAction = 'create-directory' | 'create-file' | 'keep' | 'skip';

export interface InitStep {
  action: InitAction;
  path: string;
  /** null = shared Boardroom folders (the providers root and the folders above it). */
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
