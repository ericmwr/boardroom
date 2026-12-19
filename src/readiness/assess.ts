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
import { inspectHome, planInitialization, resolveProvidersRoot } from './homes.ts';
import { inspectWorkingDirectory } from './isolation.ts';
import { listNames } from './names.ts';
import { stageTable } from './stages.ts';
import { NULL_PROBE, type MetadataProbe } from './metadata-probe.ts';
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
} from './types.ts';

export interface ReadinessOptions {
  platform: NodeJS.Platform;
  /** Environment to inspect. Names are listed; only non-secret location values are read. */
  env: Readonly<Record<string, string | undefined>>;
  homeDir: string;
  repoRoot: string;
  providersRootOverride?: string;
  explicitExecutables?: Partial<Record<ReadinessProvider, string>>;
  probe?: MetadataProbe;
  /** Test hook: replaces fs.lstatSync for the parent-folder presence checks (isolation.ts). */
  isolationLstat?: (p: string) => import('node:fs').Stats;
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

function nextActionsFor(provider: ReadinessProvider, exec: ExecutableAssessment, home: HomeAssessment, billing: BillingEnvironment, work: WorkingDirectoryReport): string[] {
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
  if (home.status === 'MODIFIED') out.push('Configuration drift: compare the isolation files with docs/readiness/README.md by hand; Boardroom never overwrites them.');
  if (exec.authorization.approval === 'DIFFERS_FROM_APPROVED_IDENTITY') out.push('The executable no longer matches its approved identity (for example after an update). Do not run it; a new identity needs review and approval.');
  else if (exec.identity !== null && exec.identity.status !== 'COMPUTED') out.push(`The executable's content identity could not be established (${exec.identity.status}); run the diagnostic again once it is stable and readable.`);
  if (work.isolation === 'CONTAMINATED') {
    out.push(
      `Working directory isolation is CONTAMINATED: ${work.isolationReason} This is a protective refusal. Boardroom never reads, changes, moves or deletes these entries, and you do not need to change your own instruction or configuration files. A working-directory location outside unrelated folders will be set up by a separate, authorized assignment (004B.5, Option B); until then, readiness stays BLOCKED.`,
    );
    if (home.status === 'ABSENT' || home.status === 'EMPTY') out.push('Do not apply initialization (--init --apply) until the working-directory location is resolved; the read-only preview (--init) remains available.');
  }
  if (work.isolation === 'UNCERTAIN') {
    out.push(
      `Working directory isolation is UNCERTAIN: ${work.isolationReason} This blocks the highest readiness level (F-011). It can be resolved by a future, separately authorized, narrowly scoped isolation diagnostic (not part of this tool), or by a separately configured runtime work root outside the user profile (Option B, ADR-005 section 1a), which a separate, authorized assignment provides. Do not move the providers root (--root) for this: it holds the dedicated provider homes, which stay under %LOCALAPPDATA%. Boardroom never moves or changes personal provider folders.`,
    );
  }
  if (billing.status === 'CONFLICT') out.push(provider === 'codex' && billing.blockingNames.includes('OPENAI_API_KEY') ? 'Keep OPENAI_API_KEY as it is; for M0B use the per-window removal in 003B D4.' : `Review the blocking variable names (${listNames(billing.blockingNames)}); they are left unchanged.`);
  out.push('Account-side billing settings (003B section 5.1) remain Eric\'s confirmation.');
  return out;
}

export function classifyProvider(exec: ExecutableAssessment, home: HomeAssessment, billing: BillingEnvironment, work: WorkingDirectoryReport): { readiness: ProviderReadiness; reason: string; missing: string[] } {
  if (exec.status === 'NOT_FOUND') return { readiness: 'UNAVAILABLE', reason: 'No executable found.', missing: ['Native executable'] };
  if (BLOCKING_EXEC.has(exec.status)) return { readiness: 'BLOCKED', reason: `Executable: ${exec.status}.`, missing: ['A single, acceptable native executable'] };
  if (exec.authorization.approval === 'DIFFERS_FROM_APPROVED_IDENTITY') return { readiness: 'BLOCKED', reason: 'Executable content differs from the approved identity.', missing: ['An executable matching an approved identity'] };
  if (home.status === 'FOREIGN' || home.status === 'INVALID' || home.status === 'UNAVAILABLE') return { readiness: 'BLOCKED', reason: `Dedicated home: ${home.status}.`, missing: ['A usable dedicated home location'] };
  if (work.status === 'INVALID' || work.status === 'UNAVAILABLE') return { readiness: 'BLOCKED', reason: `Working directory: ${work.status}.`, missing: ['A usable empty working directory'] };
  const missing: string[] = [];
  if (exec.status === 'NATIVE_UNVERIFIED') missing.push('Verified signature and publisher');
  if (exec.identity === null || exec.identity.status !== 'COMPUTED') missing.push('Readable, stable executable content identity');
  if (home.status !== 'INITIALIZED') missing.push(`Initialized dedicated home (${home.homeVariable})`);
  if (work.status !== 'EMPTY') missing.push('Empty Boardroom working directory');
  const isolationItem = work.isolation === 'NO_CONTAMINATION_FOUND' ? null
    // F-011: uncertain isolation is not resolved isolation. It stays distinct from CONTAMINATED
    // (a prerequisite, not a block), so a future authorized isolation diagnostic is not itself blocked.
    : work.isolation === 'UNCERTAIN' ? 'Resolved working-directory isolation (now UNCERTAIN; needs a separately authorized isolation diagnostic or a separate runtime work root, Option B)'
    : work.isolation === 'CONTAMINATED' ? null
    : `Resolved working-directory isolation (now ${work.isolation})`;
  if (isolationItem !== null) missing.push(isolationItem);
  if (billing.status === 'CONFLICT') missing.push(`Billing environment without blocking variable names (${listNames(billing.blockingNames)})`);
  if (exec.authorization.approval !== 'MATCHES_APPROVED_IDENTITY') missing.push('Approved execution identity (a separate, reviewed authorization; F-010)');
  // Consistent with stage 3 (BLOCKED): contamination blocks (004B.3, F-011). The other
  // outstanding offline prerequisites are still listed after it (004B.6, O-1).
  if (work.isolation === 'CONTAMINATED') {
    return { readiness: 'BLOCKED', reason: `Working-directory isolation: CONTAMINATED. ${work.isolationReason}`, missing: ['A working directory whose parent folders hold no instruction or configuration entries (now CONTAMINATED)', ...missing] };
  }
  if (missing.length > 0) return { readiness: 'PREREQUISITES_MISSING', reason: `Missing: ${missing.join('; ')}.`, missing };
  return {
    readiness: 'READY_FOR_PROVIDER_COMMAND_CHECKS',
    reason: `Offline prerequisites met. This grants no authority to run the provider. Isolation: ${work.isolation} (offline presence checks only). Authentication, subscription eligibility and billing remain NOT VERIFIED; M0B is NOT AUTHORIZED.`,
    missing,
  };
}

function providerFields(p: Pick<ProviderReport, 'provider' | 'executable' | 'home' | 'billing'>, work: WorkingDirectoryReport): Pick<ProviderReport, 'readiness' | 'readinessReason' | 'missingPrerequisites' | 'nextActions' | 'stages'> {
  const cls = classifyProvider(p.executable, p.home, p.billing, work);
  return { readiness: cls.readiness, readinessReason: cls.reason, missingPrerequisites: cls.missing, nextActions: nextActionsFor(p.provider, p.executable, p.home, p.billing, work), stages: stageTable(p.executable, p.home, work, p.billing) };
}

function profileDirFor(o: ReadinessOptions, view: EnvView): string {
  return o.platform === 'win32' ? (view.get('USERPROFILE') ?? o.homeDir) : o.homeDir;
}

/**
 * After an explicit initialization: re-inspect the providers root and the
 * homes (read-only) and recompute each provider's classification. Executable
 * and environment facts are kept from the original pass.
 */
export function refreshHomes(a: ReadinessAssessment, o: ReadinessOptions): ReadinessAssessment {
  const view = createEnvView(o.env, o.platform);
  const root = resolveProvidersRoot({ platform: o.platform, env: view, homeDir: o.homeDir, repoRoot: o.repoRoot, ...(o.providersRootOverride !== undefined ? { override: o.providersRootOverride } : {}) });
  const work = inspectWorkingDirectory({ platform: o.platform, profileDir: profileDirFor(o, view), repoRoot: o.repoRoot, root, ...(o.isolationLstat !== undefined ? { lstat: o.isolationLstat } : {}) });
  const providers = a.providers.map((p) => {
    const home = inspectHome(root, p.provider);
    return { ...p, home, ...providerFields({ ...p, home }, work) };
  });
  return { environment: { ...a.environment, providersRoot: root, workingDirectory: work }, providers, initPlan: a.initPlan };
}

export async function assessReadiness(o: ReadinessOptions): Promise<ReadinessAssessment> {
  const view = createEnvView(o.env, o.platform);
  const probe = o.probe ?? NULL_PROBE;
  const root = resolveProvidersRoot({ platform: o.platform, env: view, homeDir: o.homeDir, repoRoot: o.repoRoot, ...(o.providersRootOverride !== undefined ? { override: o.providersRootOverride } : {}) });

  // Collect every candidate first, so one probe run covers all files.
  const collected = READINESS_PROVIDERS.map((p) => {
    const explicit = o.explicitExecutables?.[p];
    return { provider: p, explicit, ...collectCandidates(p, { platform: o.platform, env: view, ...(explicit !== undefined ? { explicitPath: explicit } : {}) }) };
  });
  const gitPaths = gitCandidatePaths(o.platform, view);
  const probeFiles: string[] = [];
  for (const c of collected) for (const x of c.candidates) if ((x.kind === 'native-exe' || x.kind === 'redirect-shim') && !probeFiles.includes(x.path)) probeFiles.push(x.path);
  for (const g of gitPaths) if (!probeFiles.includes(g)) probeFiles.push(g);
  const probed = probe.available ? await probe.probe(probeFiles) : null;
  const resultFor = (p: string) => (probed === null ? null : (probed.files[probeFiles.indexOf(p)] ?? null));

  const work = inspectWorkingDirectory({ platform: o.platform, profileDir: profileDirFor(o, view), repoRoot: o.repoRoot, root, ...(o.isolationLstat !== undefined ? { lstat: o.isolationLstat } : {}) });
  const findings = buildEnvironmentReport({
    platform: o.platform,
    env: view,
    homeDir: o.homeDir,
    providersRoot: root,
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

  const homes = READINESS_PROVIDERS.map((p) => inspectHome(root, p));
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
      ...providerFields({ provider: c.provider, executable: exec, home, billing }, work),
      unverifiedAssumptions: [...UNVERIFIED[c.provider]],
      authentication: 'NOT_VERIFIED',
      subscriptionEligibility: 'NOT_VERIFIED',
      billingBehaviour: 'NOT_VERIFIED',
      liveVerification: 'NOT_AUTHORIZED',
    };
  });

  return { environment: findings, providers, initPlan: planInitialization(root, homes, work) };
}
