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
  /** Always false: discovery never runs a candidate. */
  executed: false;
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
}

// ---------------------------------------------------------------------------
// Dedicated provider homes
// ---------------------------------------------------------------------------

export type HomeStatus = 'ABSENT' | 'EMPTY' | 'INITIALIZED' | 'MODIFIED' | 'FOREIGN' | 'INVALID' | 'UNAVAILABLE';

export type TemplateFileState = 'absent' | 'matches' | 'differs' | 'not-inspected';

export interface HomeAssessment {
  provider: ReadinessProvider;
  homeVariable: string;
  path: string | null;
  status: HomeStatus;
  reason: string;
  markerPresent: boolean;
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

export interface ProviderReport {
  provider: ReadinessProvider;
  displayName: string;
  readiness: ProviderReadiness;
  readinessReason: string;
  executable: ExecutableAssessment;
  home: HomeAssessment;
  billing: BillingEnvironment;
  missingPrerequisites: string[];
  nextActions: string[];
  unverifiedAssumptions: string[];
  /** Fixed: discovery can never establish these. */
  authentication: 'NOT_VERIFIED';
  subscriptionEligibility: 'NOT_VERIFIED';
  billingBehaviour: 'NOT_VERIFIED';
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
  probe: { name: string; ran: boolean; error: string | null };
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

export type InitAction = 'create-directory' | 'create-file' | 'keep' | 'skip';

export interface InitStep {
  action: InitAction;
  path: string;
  provider: ReadinessProvider | null;
  reason: string;
  /** For create-file: the template written (identifier only). */
  template?: string;
  bytes?: number;
  /** Short content hash (16 hex characters) of the file to be written. */
  contentHash?: string;
}

export interface InitPlan {
  root: ProvidersRootInfo;
  steps: InitStep[];
  /** Providers for which nothing will be written, with the reason. */
  blocked: { provider: ReadinessProvider | null; reason: string }[];
}

export type InitStepOutcome = 'created' | 'already-exists' | 'kept' | 'skipped' | 'failed' | 'not-attempted';

export interface InitResult {
  steps: (InitStep & { outcome: InitStepOutcome; detail: string })[];
  created: number;
  failed: number;
}

export interface ReadinessAssessment {
  environment: EnvironmentReport;
  providers: ProviderReport[];
  initPlan: InitPlan;
}
