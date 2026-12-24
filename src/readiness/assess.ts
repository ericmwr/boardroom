/**
 * Readiness assessment: combines executable discovery, dedicated-home
 * inspection, environment readiness and billing-environment findings into
 * explicit per-provider classifications.
 *
 * The highest classification, READY_FOR_PROVIDER_COMMAND_CHECKS, means only
 * that the next step of the 003B sequence (non-model provider commands such
 * as --version, separately authorized) could be prepared. It never means
 * that the provider is signed in, that the subscription covers headless use,
 * or that billing is safe: those stay NOT_VERIFIED in every report.
 */
import { applyProbe, collectCandidates, selectExecutable, withIdentity } from './discovery.ts';
import { blockingNamesFor, createEnvView, type EnvView } from './env-access.ts';
import { buildEnvironmentReport, gitCandidatePaths } from './environment.ts';
import { buildProbeTree, FsGuard } from './fs-guard.ts';
import { homeNeedsPrivacyCheck, homePath, homesGuard, homesProbeTargets, inspectHome, planInitialization, providersRootLocation, resolveProvidersRoot, HOME_PRIVACY_NOT_EVALUATED, type RootOptions } from './homes.ts';
import { inspectWorkingDirectory } from './isolation.ts';
import { evaluateContractD } from './sddl.ts';
import { prepareWorkRoot, type ProbeAnswer, type WorkRootIo, type WorkRootOwnershipEvidence } from './work-root.ts';
import { evaluateJournalEvidence, journalNotEvaluated, NATIVE_JOURNAL_READ_IO, planJournal } from './journal-evidence.ts';
import { s4Preview, s4PreviewNotEvaluated } from './s4-preview.ts';
import type { Presence } from '../workroot/writer-lock.ts';
import { listNames } from './names.ts';
import { stageTable } from './stages.ts';
import { NULL_PROBE, type MetadataProbe, type SecurityProbeRequest } from './metadata-probe.ts';
import { PROVIDER_SPECS } from './providers.ts';
import {
  fact,
  READINESS_PROVIDERS,
  unavailable,
  type BillingEnvironment,
  type EnvFinding,
  type ExecutableAssessment,
  type HomeAssessment,
  type ProviderReadiness,
  type ApprovedExecutableIdentity,
  type ProviderReport,
  type ReadinessAssessment,
  type ReadinessProvider,
  type WorkingDirectoryReport,
  type WorkRootReport,
  type WorkRootStatus,
} from './types.ts';

export interface ReadinessOptions {
  platform: NodeJS.Platform;
  /** Environment to inspect. Names are listed; only non-secret location values are read. */
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  repoRoot: string;
  providersRootOverride?: string;
  /**
   * The runtime work root (--work-root). Absent = NOT_CONFIGURED: there is no
   * default, no environment variable and no configuration file (E-10, A).
   */
  workRootOverride?: string;
  explicitExecutables?: Partial<Record<ReadinessProvider, string>>;
  probe?: MetadataProbe;
  /**
   * Test hook (confined fixtures only; R24, R25 to R29): replaces every
   * file-system read of the work-root validation, including the
   * parent-folder presence checks. Production never supplies it.
   */
  workRootIo?: WorkRootIo;
  /** Test hook (confined fixtures only): synthetic ownership evidence. Production evidence comes only from the trusted journal reader (005B.3D). */
  workRootOwnershipEvidence?: WorkRootOwnershipEvidence;
  /**
   * Test hook (confined fixtures only; 005B.3D): answers the writer-presence
   * checks G1 and G5. Production probes the writer's named pipe for the
   * token user and never supplies this.
   */
  journalWriterPresence?: () => Promise<Presence>;
  /** Test hook: approved execution identities (default: the reviewed, empty list). */
  approvedIdentities?: readonly ApprovedExecutableIdentity[];
  /** Test hooks. */
  osRelease?: string;
  osArch?: string;
}

export { listNames };

const BLOCKING_EXEC = new Set(['LAUNCHER_ONLY', 'UNSUPPORTED', 'AMBIGUOUS', 'EXPLICIT_INVALID', 'NATIVE_REJECTED']);

export function billingEnvironment(provider: ReadinessProvider, findings: readonly EnvFinding[], view: EnvView): BillingEnvironment {
  const blocking = blockingNamesFor(provider, findings);
  const homeVar = PROVIDER_SPECS[provider].homeVariable;
  const notes: string[] = [];
  if (provider === 'codex') {
    if (blocking.includes('OPENAI_API_KEY')) {
      notes.push(
        'OPENAI_API_KEY is set (name only; value never read). It is preserved: this tool never changes, removes or reads it. Boardroom never passes it to a child, and the M0A billing guard is unchanged: it blocks Codex launches while the name is present in Boardroom\'s environment.',
        'Per 003B decision D4, a future M0B run would start from a PowerShell window in which Eric first runs Remove-Item Env:OPENAI_API_KEY (that window only; the global setting stays).',
      );
    }
    notes.push('Subscription-only intent: the Codex template sets forced_login_method = "chatgpt", so an API-key credential in the dedicated home makes Codex log out and exit rather than bill the API.');
  }
  if (provider === 'claude') notes.push('A claude.ai sign-in is the intended credential. ANTHROPIC_API_KEY, if ever set, is "always used" in -p mode [003B A3]; the guard blocks Claude launches while any such name is present.');
  if (provider === 'grok') notes.push('The Grok template contains no model.api_key or model.env_key, which would outrank a sign-in [003B G8]. Names of the CLI 2.0.9 --api-key / --auth-token environment equivalents are still unknown [003B U5].');
  return { provider, status: blocking.length > 0 ? 'CONFLICT' : 'CLEAR', blockingNames: blocking, homeVariableSetGlobally: view.has(homeVar), notes, valuesRead: false };
}

const UNVERIFIED: Readonly<Record<ReadinessProvider, readonly string[]>> = {
  claude: [
    'Sign-in method and subscription coverage are not verified (claude auth status is a later, separately authorized step).',
    'Whether --safe-mode applies to -p is unverified [003B U10].',
    'Whether claude.ai synced skills load despite the template settings is unverified until a system/init event is observed in M0B.',
    'The managed-settings.json location is taken from documentation and is reported as inferred.',
    'Template settings marked version-dependent were checked against documentation retrieved 2026-12-18, not against the installed version.',
  ],
  codex: [
    'Sign-in method and subscription coverage are not verified (codex login status is a later, separately authorized step).',
    'The official PowerShell installer\'s install location and uninstall procedure are undocumented [003B U7]; discovery relies on PATH and the npm layout.',
    'Precedence between an environment API key and a saved ChatGPT sign-in is undocumented [003B U8].',
    'AGENTS.md loading outside a Git repository is unverified [003B U9].',
    'No publisher is documented, so a valid signature cannot be matched to an expected publisher.',
  ],
  grok: [
    'Sign-in method and subscription coverage of headless use are not verified [003B U1]; grok whoami is a later, separately authorized step.',
    'Bare -p reading the prompt from stdin is pending native executable verification [003B U2].',
    'Tool-denial syntax and headless behaviour when a tool is needed are unverified [003B U3].',
    'Environment-variable names for --api-key / --auth-token are unknown [003B U5].',
    'The Windows installer\'s bundled Git side effect and uninstall are undocumented [003B U6].',
    'No publisher is documented, so a valid signature cannot be matched to an expected publisher.',
    'The first-party model identifier to pin is not chosen (grok models is a later, separately authorized step).',
  ],
};

const NO_ROOT_MOVE = 'Do not move the providers root (--root) for this: it holds the dedicated provider homes, which stay under %LOCALAPPDATA%.';

export function workRootActions(work: WorkingDirectoryReport, wr: WorkRootReport): string[] {
  const out: string[] = [];
  switch (wr.status) {
    case 'NOT_CONFIGURED':
      out.push(`Configure the runtime work root: run the diagnostic again with --work-root <absolute path>, a folder outside your user profile, every repository and the providers root (Option B, ADR-007). There is no default location. This tool only checks it; it never creates it. ${NO_ROOT_MOVE}`);
      break;
    case 'ABSENT':
      out.push('The configured runtime work root does not exist yet. Creating it with a private, protected access list is a separate, authorized step (S4) that this tool never performs. Do not create the folder by hand: a folder Boardroom did not create is never adopted.');
      break;
    case 'UNCERTAIN':
      out.push(`The runtime work root could not be fully verified (${wr.reason}) Run the diagnostic on native Windows from a normal (not elevated) window. Until it is verified, providers cannot reach the top readiness level.`);
      break;
    case 'INVALID':
      out.push(`The configured runtime work root was refused (${wr.reason}) Choose another --work-root; Boardroom never changes the folder or its parents. ${NO_ROOT_MOVE}`);
      break;
    case 'EXISTS_NOT_OWNED':
    case 'FOREIGN':
      out.push(`The folder named by --work-root already exists (${wr.status}). Boardroom cannot prove it created it, so it is never adopted, and nothing in it is read or changed. Choose a --work-root path that does not exist yet.`);
      break;
    case 'INCOMPLETE':
      out.push('The runtime work root was only partly created. Resuming needs the same separate authorization as creation (steps S3 and S4); nothing is repaired automatically.');
      break;
    default:
      break;
  }
  if (work.isolation === 'CONTAMINATED') {
    out.push(
      `Working directory isolation is CONTAMINATED: ${work.isolationReason} This is a protective refusal. Boardroom never reads, changes, moves or deletes these entries, and you do not need to change your own instruction or configuration files. Choose a --work-root whose parent folders hold no such entries; until then, readiness stays BLOCKED.`,
    );
  }
  if (work.isolation === 'UNCERTAIN') {
    out.push(
      `Working directory isolation is UNCERTAIN: ${work.isolationReason} This blocks the highest readiness level (F-011). It can be resolved by a future, separately authorized, narrowly scoped isolation diagnostic (not part of this tool), or by configuring --work-root with a runtime work root outside the user profile whose parent folders can all be inspected (Option B, ADR-007). ${NO_ROOT_MOVE} Boardroom never moves or changes personal provider folders.`,
    );
  }
  return out;
}

function nextActionsFor(provider: ReadinessProvider, exec: ExecutableAssessment, home: HomeAssessment, billing: BillingEnvironment, work: WorkingDirectoryReport, workRoot: WorkRootReport): string[] {
  const spec = PROVIDER_SPECS[provider];
  const out: string[] = [];
  switch (exec.status) {
    case 'NOT_FOUND':
      out.push(provider === 'claude' ? 'Claude Code was not found. Decide on the executable per 003B D1.' : `Install ${spec.displayName} only after Eric approves the install method (003B ${provider === 'codex' ? 'D2' : 'D3'}). This tool never installs anything.`);
      break;
    case 'LAUNCHER_ONLY':
      out.push('Only a launcher was found. Record the native executable path, or install a native build after approval. Then run this diagnostic again.');
      break;
    case 'AMBIGUOUS':
      out.push(`Choose one native executable and run again with --exe ${provider}=<absolute path>.`);
      break;
    case 'EXPLICIT_INVALID':
      out.push('Correct the --exe path: it must be an absolute path to a native executable.');
      break;
    case 'NATIVE_REJECTED':
      out.push('Do not use this executable. Report the signature result; reinstall from the official source only after approval.');
      break;
    case 'NATIVE_UNVERIFIED':
      out.push(spec.expectedPublishers.length === 0 ? 'Eric confirms the reported publisher; a reviewed change then records it as the expected publisher.' : 'Run this diagnostic on native Windows so the Authenticode signature can be read.');
      break;
    default:
      break;
  }
  if (home.status === 'ABSENT' || home.status === 'EMPTY' || home.status === 'MODIFIED') out.push('Review the proposed file-system changes; initialization runs only when separately authorized (--init, then --init --apply).');
  if (home.status === 'FOREIGN') out.push('The dedicated home location holds content not created by Boardroom. Decide whether to move it yourself or choose another root; Boardroom will not touch it.');
  if (home.status === 'INVALID' || home.status === 'UNAVAILABLE') out.push(`Fix the dedicated home or providers root: ${home.reason}`);
  if (home.status === 'UNVERIFIED') out.push(`The dedicated home or a folder above it could not be verified, so nothing inside it was inspected (${home.reason}). Run the diagnostic on native Windows from a normal (not elevated) window.`);
  if (home.status === 'MODIFIED') out.push('Configuration drift: compare the isolation files with docs/readiness/README.md by hand; Boardroom never overwrites them.');
  if (exec.authorization.approval === 'DIFFERS_FROM_APPROVED_IDENTITY') out.push('The executable no longer matches its approved identity (for example after an update). Do not run it; a new identity needs review and approval.');
  else if (exec.identity !== null && exec.identity.status !== 'COMPUTED') out.push(`The executable's content identity could not be established (${exec.identity.status}); run the diagnostic again once it is stable and readable.`);
  out.push(...workRootActions(work, workRoot));
  if (home.privacy.privacy === 'NOT_PRIVATE') out.push(`The dedicated home's access list grants access to another account or group (contract D, I-3): ${home.privacy.reason} Boardroom never changes permissions; review them yourself. This provider stays BLOCKED until the home is private.`);
  else if (home.privacy.privacy === 'NOT_USABLE' || home.privacy.privacy === 'UNCERTAIN' || home.privacy.privacy === 'NOT_EVALUATED') out.push(`The dedicated home's permissions could not be confirmed (contract D ${home.privacy.privacy}): ${home.privacy.reason} Run the diagnostic on native Windows from a normal (not elevated) window.`);
  if (billing.status === 'CONFLICT') out.push(provider === 'codex' && billing.blockingNames.includes('OPENAI_API_KEY') ? 'Keep OPENAI_API_KEY as it is; for M0B use the per-window removal in 003B D4.' : `Review the blocking variable names (${listNames(billing.blockingNames)}); they are left unchanged.`);
  out.push('Account-side billing settings (003B section 5.1) remain Eric\'s confirmation.');
  return out;
}

/** ADR-007 section 3.3, Architect decision I-1. */
export const WORK_ROOT_BLOCKING: ReadonlySet<WorkRootStatus> = new Set(['INCOMPLETE', 'EXISTS_NOT_OWNED', 'FOREIGN', 'INVALID']);

function workRootItem(wr: WorkRootReport): string | null {
  switch (wr.status) {
    case 'OK':
      return null;
    case 'NOT_CONFIGURED':
      return 'Runtime work root configured with --work-root (now NOT_CONFIGURED; Option B)';
    case 'ABSENT':
      return 'Runtime work root created by Boardroom (now ABSENT; creation is a separate, authorized step S4)';
    case 'UNCERTAIN':
      return 'Verified runtime work root (now UNCERTAIN)';
    default:
      return `A usable runtime work root (now ${wr.status})`;
  }
}

/**
 * Independent blockers keep their precedence (I-1): an unavailable
 * executable stays UNAVAILABLE; executable and identity blockers, unusable
 * homes, a NOT_PRIVATE home (I-3), a blocking work-root status and
 * contamination each block; a missing work-root configuration only adds a
 * prerequisite and never overrides a block. Every other outstanding offline
 * prerequisite is still listed after a block (O-1).
 */
export function classifyProvider(exec: ExecutableAssessment, home: HomeAssessment, billing: BillingEnvironment, work: WorkingDirectoryReport, workRoot: WorkRootReport): { readiness: ProviderReadiness; reason: string; missing: string[] } {
  if (exec.status === 'NOT_FOUND') return { readiness: 'UNAVAILABLE', reason: 'No executable found.', missing: ['Native executable'] };
  if (BLOCKING_EXEC.has(exec.status)) return { readiness: 'BLOCKED', reason: `Executable: ${exec.status}.`, missing: ['A single, acceptable native executable'] };
  if (exec.authorization.approval === 'DIFFERS_FROM_APPROVED_IDENTITY') return { readiness: 'BLOCKED', reason: 'Executable content differs from the approved identity.', missing: ['An executable matching an approved identity'] };
  if (home.status === 'FOREIGN' || home.status === 'INVALID' || home.status === 'UNAVAILABLE') return { readiness: 'BLOCKED', reason: `Dedicated home: ${home.status}.`, missing: ['A usable dedicated home location'] };
  const missing: string[] = [];
  if (exec.status === 'NATIVE_UNVERIFIED') missing.push('Verified signature and publisher');
  if (exec.identity === null || exec.identity.status !== 'COMPUTED') missing.push('Readable, stable executable content identity');
  if (home.status === 'UNVERIFIED') missing.push(`Verified dedicated home (${home.homeVariable}; now UNVERIFIED)`);
  else if (home.status !== 'INITIALIZED') missing.push(`Initialized dedicated home (${home.homeVariable})`);
  const hp = home.privacy.privacy;
  if (hp === 'UNCERTAIN' || hp === 'NOT_EVALUATED' || hp === 'NOT_USABLE') missing.push(`Confirmed private dedicated home permissions (contract D, now ${hp})`);
  const wrItem = workRootItem(workRoot);
  if (wrItem !== null && !WORK_ROOT_BLOCKING.has(workRoot.status)) missing.push(wrItem);
  // F-011: uncertain isolation is not resolved isolation (a prerequisite, not a block).
  // UNAVAILABLE isolation follows from the work root itself and is covered by its item.
  if (work.isolation === 'UNCERTAIN') missing.push('Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a --work-root whose parent folders can all be inspected, Option B)');
  if (billing.status === 'CONFLICT') missing.push(`Billing environment without blocking variable names (${listNames(billing.blockingNames)})`);
  if (exec.authorization.approval !== 'MATCHES_APPROVED_IDENTITY') missing.push('Approved execution identity (a separate, reviewed authorization; F-010)');
  // Blocks, in order; each still lists the other outstanding prerequisites after its own item.
  if (hp === 'NOT_PRIVATE') {
    return { readiness: 'BLOCKED', reason: `Dedicated home not private (contract D, I-3): ${home.privacy.reason}`, missing: ['A dedicated home whose access list grants only the current user, SYSTEM and Administrators (now NOT_PRIVATE)', ...missing] };
  }
  if (WORK_ROOT_BLOCKING.has(workRoot.status)) {
    const extra = work.isolation === 'CONTAMINATED' ? ['A work root whose parent folders hold no instruction or configuration entries (now CONTAMINATED)'] : [];
    return { readiness: 'BLOCKED', reason: `Runtime work root: ${workRoot.status}. ${workRoot.reason}`, missing: [wrItem!, ...extra, ...missing] };
  }
  if (work.isolation === 'CONTAMINATED') {
    return { readiness: 'BLOCKED', reason: `Working-directory isolation: CONTAMINATED. ${work.isolationReason}`, missing: ['A work root whose parent folders hold no instruction or configuration entries (now CONTAMINATED)', ...missing] };
  }
  if (missing.length > 0) return { readiness: 'PREREQUISITES_MISSING', reason: `Missing: ${missing.join('; ')}.`, missing };
  return {
    readiness: 'READY_FOR_PROVIDER_COMMAND_CHECKS',
    reason: `Offline prerequisites met. This grants no authority to run the provider. Isolation: ${work.isolation} (offline presence checks only). Authentication, subscription eligibility and billing remain NOT VERIFIED; M0B is NOT AUTHORIZED.`,
    missing,
  };
}

function providerFields(p: Pick<ProviderReport, 'provider' | 'executable' | 'home' | 'billing'>, work: WorkingDirectoryReport, workRoot: WorkRootReport): Pick<ProviderReport, 'readiness' | 'readinessReason' | 'missingPrerequisites' | 'nextActions' | 'stages'> {
  const cls = classifyProvider(p.executable, p.home, p.billing, work, workRoot);
  return { readiness: cls.readiness, readinessReason: cls.reason, missingPrerequisites: cls.missing, nextActions: nextActionsFor(p.provider, p.executable, p.home, p.billing, work, workRoot), stages: stageTable(p.executable, p.home, work, p.billing, workRoot) };
}

function profileDirFor(o: ReadinessOptions, view: EnvView): string {
  return o.platform === 'win32' ? (view.get('USERPROFILE') ?? o.homeDir) : o.homeDir;
}

function rootOptions(o: ReadinessOptions, view: EnvView): RootOptions {
  return { platform: o.platform, env: view, homeDir: o.homeDir, repoRoot: o.repoRoot, ...(o.providersRootOverride !== undefined ? { override: o.providersRootOverride } : {}) };
}

/**
 * The providers root's chain and the homes, read by one probe run and then
 * inspected through the ordered guard (A-019-03). Used after an explicit
 * initialization (--init --apply only): a second, read-only probe run covers
 * the folders and files that initialization just created.
 */
async function probeHomesOnly(o: ReadinessOptions, view: EnvView): Promise<ReturnType<typeof homesGuard>> {
  const probe = o.probe ?? NULL_PROBE;
  const nodes = o.platform === 'win32' ? buildProbeTree(homesProbeTargets(rootOptions(o, view))) : [];
  let answer: ProbeAnswer | null = null;
  if (o.platform === 'win32' && probe.available && nodes.length > 0) {
    const out = await probe.probe([], { nodes, volumeRoot: null });
    answer = { nodes, result: out.security ?? null };
  }
  return homesGuard(o.platform, answer);
}

/**
 * After an explicit initialization: re-inspect the providers root and the
 * homes (read-only) and recompute each provider's classification. Executable
 * and environment facts are kept from the original pass.
 */
export async function refreshHomes(a: ReadinessAssessment, o: ReadinessOptions): Promise<ReadinessAssessment> {
  const view = createEnvView(o.env, o.platform);
  const guard = await probeHomesOnly(o, view);
  const root = resolveProvidersRoot(rootOptions(o, view), guard);
  // The work root is unchanged by initialization (it is never created by it); its result is kept.
  // Contract D of a newly created home is not re-evaluated here: it stays NOT_EVALUATED (unresolved).
  const workRoot = a.environment.workRoot;
  const work = a.environment.workingDirectory;
  const providers = a.providers.map((p) => {
    const fresh = inspectHome(root, p.provider, guard);
    const home = fresh.status === p.home.status && fresh.path === p.home.path ? { ...fresh, privacy: p.home.privacy } : fresh;
    return { ...p, home, ...providerFields({ ...p, home }, work, workRoot) };
  });
  return { environment: { ...a.environment, providersRoot: root }, providers, initPlan: a.initPlan };
}

export async function assessReadiness(o: ReadinessOptions): Promise<ReadinessAssessment> {
  const view = createEnvView(o.env, o.platform);
  const probe = o.probe ?? NULL_PROBE;
  const rootOpts = rootOptions(o, view);
  const rootPath = providersRootLocation(rootOpts).root;

  // Collect every candidate first, so one probe run covers all files.
  const collected = READINESS_PROVIDERS.map((p) => {
    const explicit = o.explicitExecutables?.[p];
    return { provider: p, explicit, ...collectCandidates(p, { platform: o.platform, env: view, ...(explicit !== undefined ? { explicitPath: explicit } : {}) }) };
  });
  const gitPaths = gitCandidatePaths(o.platform, view);
  const probeFiles: string[] = [];
  for (const c of collected) for (const x of c.candidates) if ((x.kind === 'native-exe' || x.kind === 'redirect-shim') && !probeFiles.includes(x.path)) probeFiles.push(x.path);
  for (const g of gitPaths) if (!probeFiles.includes(g)) probeFiles.push(g);
  // 005B.2C (A-019-01, A-019-03): no file-system inspection of the work root,
  // the providers root or the homes before the single probe run. The probe
  // walks one tree root to leaf; Node then inspects through the ordered guard.
  const preparedWorkRoot = prepareWorkRoot({
    platform: o.platform,
    env: view,
    profileDir: profileDirFor(o, view),
    repoRoot: o.repoRoot,
    providersRoot: rootPath,
    homePaths: rootPath === null ? [] : READINESS_PROVIDERS.map((p) => homePath(rootPath, p)),
    configured: o.workRootOverride,
    ...(o.workRootIo !== undefined ? { io: o.workRootIo } : {}),
    ...(o.workRootOwnershipEvidence !== undefined ? { ownershipEvidence: o.workRootOwnershipEvidence } : {}),
  });
  // 005B.3D: the journal's chain and file join the same probe tree, only when a work root is to be validated.
  const journalPlan = o.platform === 'win32' && preparedWorkRoot.needs !== null && o.workRootOwnershipEvidence === undefined ? planJournal(o.platform, view, o.homeDir) : null;
  const nodes = o.platform === 'win32' ? buildProbeTree([...(preparedWorkRoot.needs?.targets ?? []), ...(journalPlan?.targets ?? []), ...homesProbeTargets(rootOpts)]) : [];
  const securityRequest: SecurityProbeRequest | undefined = o.platform === 'win32' && nodes.length > 0 ? { nodes, volumeRoot: preparedWorkRoot.needs?.volumeRoot ?? null } : undefined;
  const probed = probe.available ? await probe.probe(probeFiles, securityRequest) : null;
  const resultFor = (p: string) => (probed === null ? null : (probed.files[probeFiles.indexOf(p)] ?? null));
  const answer: ProbeAnswer | null = securityRequest === undefined ? null : { nodes, result: probed === null ? null : (probed.security ?? null) };
  const security = answer?.result ?? null;
  // Production ownership evidence comes only from the trusted journal reader (journal-evidence.ts).
  const evaluated =
    journalPlan !== null && o.workRootOverride !== undefined
      ? await evaluateJournalEvidence({ platform: o.platform, plan: journalPlan, prepared: preparedWorkRoot, answer, configured: o.workRootOverride, ...(o.journalWriterPresence !== undefined ? { writerPresence: o.journalWriterPresence } : {}) })
      : null;
  const wrOutcome = evaluated?.outcome ?? preparedWorkRoot.finish(answer);
  const workRoot = evaluated?.workRoot ?? wrOutcome.report;
  const workRootJournal =
    evaluated?.journal ??
    journalNotEvaluated(
      o.workRootOwnershipEvidence !== undefined
        ? 'Synthetic ownership evidence (test fixture only) replaces the journal in this run.'
        : o.platform !== 'win32'
          ? `The journal is evaluated on Windows only (platform ${o.platform}).`
          : o.workRootOverride === undefined
            ? 'No --work-root is configured, so no journal evidence is needed.'
            : 'The configured work root was refused before any file-system access.',
    );
  // 009A: advisory only. Computed last from the answers above; nothing below reads it except the report.
  const previewLocation = journalPlan?.location;
  const s4 =
    evaluated !== null && previewLocation?.ok === true && answer !== null && answer.result !== null
      ? s4Preview(previewLocation.location, () => new FsGuard({ api: previewLocation.location.api, caseInsensitive: previewLocation.location.caseInsensitive, lstat: NATIVE_JOURNAL_READ_IO.lstat, probe: { nodes: answer.nodes, result: answer.result } }), answer.result.token, wrOutcome)
      : s4PreviewNotEvaluated('The preview needs Windows, a valid --work-root, a journal location inside the profile and a probe answer.');
  const work = inspectWorkingDirectory({ workRoot, findings: wrOutcome.findings, ancestorsInspected: wrOutcome.ancestorsInspected, ancestorsComplete: wrOutcome.ancestorsComplete });
  const guard = homesGuard(o.platform, answer);
  const root = resolveProvidersRoot(rootOpts, guard);
  const homes = READINESS_PROVIDERS.map((p) => inspectHome(root, p, guard)).map((h) => {
    if (!homeNeedsPrivacyCheck(h)) return h;
    if (security === null) return { ...h, privacy: { ...HOME_PRIVACY_NOT_EVALUATED, reason: o.platform === 'win32' ? 'Contract D not read: the probe was unavailable, failed or timed out.' : `Contract D is read on Windows only (platform ${o.platform}).` } };
    // The home passed every detection (homeNeedsPrivacyCheck); its access list comes from the same probe answer.
    const pr = guard.dir(h.path!).probe;
    if (pr === null || pr.error !== null || pr.sddl === null) {
      return { ...h, privacy: { privacy: 'UNCERTAIN' as const, reason: 'The home\'s access list could not be read.', contract: null } };
    }
    const d = evaluateContractD(pr.sddl, { token: security.token });
    const { privacy, ...contract } = d;
    return { ...h, privacy: { privacy, reason: contract.findings.join(' '), contract } };
  });
  const findings = buildEnvironmentReport({
    platform: o.platform,
    env: view,
    homeDir: o.homeDir,
    providersRoot: root,
    workRoot,
    workRootJournal,
    s4Preview: s4,
    workingDirectory: work,
    system: probed?.system ?? null,
    probe: { name: probe.name, ran: probed !== null, error: probed?.error ?? (probe.available ? null : 'not available on this platform') },
    git: gitPaths.map((g) => {
      const r = resultFor(g);
      const v = r?.productVersion ?? r?.fileVersion ?? null;
      return { path: g, version: v !== null ? fact(v, 'confirmed', 'file version resource (git not executed)') : unavailable<string>(probe.available ? 'version resource not readable' : 'no metadata probe'), executed: false as const };
    }),
    ...(o.osRelease !== undefined ? { osRelease: o.osRelease } : {}),
    ...(o.osArch !== undefined ? { osArch: o.osArch } : {}),
  });

  const providers: ProviderReport[] = collected.map((c) => {
    const spec = PROVIDER_SPECS[c.provider];
    const candidates = c.candidates.map((x) => withIdentity(x.kind === 'native-exe' || x.kind === 'redirect-shim' ? applyProbe(x, resultFor(x.path), probe.name) : x));
    const exec = selectExecutable(spec, { platform: o.platform, env: view, ...(c.explicit !== undefined ? { explicitPath: c.explicit } : {}) }, candidates, c.pathMatches, o.approvedIdentities);
    const home = homes.find((h) => h.provider === c.provider)!;
    const billing = billingEnvironment(c.provider, findings.envFindings, view);
    return {
      provider: c.provider,
      displayName: spec.displayName,
      executable: exec,
      home,
      billing,
      ...providerFields({ provider: c.provider, executable: exec, home, billing }, work, workRoot),
      unverifiedAssumptions: [...UNVERIFIED[c.provider]],
      authentication: 'NOT_VERIFIED',
      subscriptionEligibility: 'NOT_VERIFIED',
      billingBehaviour: 'NOT_VERIFIED',
      liveVerification: 'NOT_AUTHORIZED',
    };
  });

  return { environment: findings, providers, initPlan: planInitialization(root, homes, guard) };
}
