/**
 * Six-stage verification table (Assignment 004B.2, C5).
 *
 * Only stages 1 to 3 can be completed by an offline diagnostic, and
 * "complete offline" never means authorized to run. Stages 4 and 5 are
 * always NOT_VERIFIED here and stage 6 is always NOT_AUTHORIZED: discovery
 * cannot establish authentication, subscription eligibility, billing
 * behaviour or live execution, and M0B is not authorized.
 *
 * Stage 5 keeps two things apart: the local inspection of environment-
 * variable NAMES (done here) and account-side billing and subscription
 * verification (never done here).
 */
import { listNames } from './names.ts';
import type { BillingEnvironment, ExecutableAssessment, HomeAssessment, StageReport, WorkingDirectoryReport, WorkRootReport } from './types.ts';

/** ADR-007 section 3.3, Architect decision I-1. */
const WORK_ROOT_STAGE_BLOCKED = new Set(['INCOMPLETE', 'EXISTS_NOT_OWNED', 'FOREIGN', 'INVALID']);

const DISCOVERY_BLOCKED = new Set(['LAUNCHER_ONLY', 'UNSUPPORTED', 'AMBIGUOUS', 'EXPLICIT_INVALID']);

export function stageTable(exec: ExecutableAssessment, home: HomeAssessment, work: WorkingDirectoryReport, billing: BillingEnvironment, workRoot: WorkRootReport): StageReport[] {
  const s1: StageReport =
    exec.status === 'NOT_FOUND'
      ? { number: 1, id: 'executable-discovery', name: 'Executable discovery', status: 'INCOMPLETE', checkedOffline: 'PATH, npm launcher targets and supported installation locations were searched.', remaining: 'No executable found. Installation needs Eric\'s approval (D2, D3); this tool never installs.' }
      : DISCOVERY_BLOCKED.has(exec.status)
        ? { number: 1, id: 'executable-discovery', name: 'Executable discovery', status: 'BLOCKED', checkedOffline: `Discovery result ${exec.status}.`, remaining: exec.selectionReason }
        : { number: 1, id: 'executable-discovery', name: 'Executable discovery', status: 'COMPLETE_OFFLINE', checkedOffline: 'Exactly one native executable selected (launchers and PATH are never used to start a provider).', remaining: 'None for discovery.' };

  const id = exec.identity;
  const idText = id === null ? 'no content identity' : id.status === 'COMPUTED' ? `SHA-256 ${id.sha256Prefix ?? '?'}… (identification only)` : `content identity ${id.status}`;
  const pubText = exec.selected === null ? 'no executable selected' : `publisher check ${exec.status}`;
  const notAuthorized = `Execution authorized: no. Approved identity: ${exec.authorization.approval}.`;
  let s2: StageReport;
  if (exec.selected === null) {
    s2 = { number: 2, id: 'executable-identity', name: 'Executable identity verification', status: s1.status === 'BLOCKED' ? 'BLOCKED' : 'INCOMPLETE', checkedOffline: 'Nothing selected, so nothing was verified.', remaining: `Complete stage 1 first. ${notAuthorized}` };
  } else if (exec.status === 'NATIVE_REJECTED' || exec.authorization.approval === 'DIFFERS_FROM_APPROVED_IDENTITY') {
    s2 = { number: 2, id: 'executable-identity', name: 'Executable identity verification', status: 'BLOCKED', checkedOffline: `${pubText}; ${idText}.`, remaining: `${exec.authorization.approval === 'DIFFERS_FROM_APPROVED_IDENTITY' ? 'The content differs from the approved identity. ' : ''}${exec.selectionReason} ${notAuthorized}` };
  } else if (exec.status !== 'NATIVE_VERIFIED' || id === null || id.status !== 'COMPUTED') {
    s2 = { number: 2, id: 'executable-identity', name: 'Executable identity verification', status: 'INCOMPLETE', checkedOffline: `${pubText}; ${idText}.`, remaining: `${exec.status === 'NATIVE_UNVERIFIED' ? 'Publisher not verified (needs native Windows signature reading, or a documented publisher that Eric confirms). ' : ''}${id === null || id.status !== 'COMPUTED' ? 'Content identity not established. ' : ''}${notAuthorized}` };
  } else {
    s2 = { number: 2, id: 'executable-identity', name: 'Executable identity verification', status: 'COMPLETE_OFFLINE', checkedOffline: `Publisher verified (${pubText}); ${idText}.`, remaining: `An execution identity is approved only by a reviewed change under a separate assignment; the full hash must be re-checked immediately before any launch. ${notAuthorized}` };
  }

  const homeBlocked = home.status === 'FOREIGN' || home.status === 'INVALID' || home.status === 'UNAVAILABLE';
  const homeNotPrivate = home.privacy.privacy === 'NOT_PRIVATE';
  const homePrivacyOpen = home.privacy.privacy === 'UNCERTAIN' || home.privacy.privacy === 'NOT_EVALUATED' || home.privacy.privacy === 'NOT_USABLE';
  const workRootBlocked = WORK_ROOT_STAGE_BLOCKED.has(workRoot.status);
  const s3Checked = `Dedicated home ${home.status} (permissions ${home.privacy.privacy}); runtime work root ${workRoot.status}; parent-folder scan ${work.isolation} (${work.ancestorsInspected} folder(s), presence only).`;
  const s3Pending = 'Empirical confirmation that the provider ignores personal configuration, cloud-synchronized skills, connectors and hooks needs a later, separately authorized step.';
  let s3: StageReport;
  if (homeBlocked || homeNotPrivate || workRootBlocked || work.isolation === 'CONTAMINATED') {
    const parts = [
      homeBlocked ? `Home: ${home.reason}` : null,
      homeNotPrivate ? `Home permissions NOT_PRIVATE (contract D): ${home.privacy.reason}` : null,
      workRootBlocked ? `Runtime work root ${workRoot.status}: ${workRoot.reason}` : null,
      work.isolation === 'CONTAMINATED' ? `Working directory: ${work.isolationReason}` : null,
    ].filter((x) => x !== null);
    s3 = { number: 3, id: 'configuration-isolation', name: 'Dedicated configuration and isolation', status: 'BLOCKED', checkedOffline: s3Checked, remaining: `${parts.join(' ')} ${s3Pending}` };
  } else if (home.status !== 'INITIALIZED' || homePrivacyOpen || workRoot.status !== 'OK' || work.isolation !== 'NO_CONTAMINATION_FOUND') {
    const items = [
      home.status === 'UNVERIFIED' ? 'verify the dedicated home (now UNVERIFIED)' : home.status !== 'INITIALIZED' ? `initialize the dedicated home (now ${home.status})` : null,
      homePrivacyOpen ? `confirm the dedicated home's permissions (contract D now ${home.privacy.privacy})` : null,
      workRoot.status === 'NOT_CONFIGURED' ? 'configure the runtime work root with --work-root (now NOT_CONFIGURED)' : workRoot.status === 'ABSENT' ? 'have Boardroom create the runtime work root in the separately authorized step S4 (now ABSENT)' : workRoot.status === 'UNCERTAIN' ? `verify the runtime work root (now UNCERTAIN: ${workRoot.reason})` : null,
      work.isolation === 'UNCERTAIN' ? `resolve or accept uncertain isolation: ${work.isolationReason}` : null,
    ].filter((x) => x !== null);
    s3 = { number: 3, id: 'configuration-isolation', name: 'Dedicated configuration and isolation', status: 'INCOMPLETE', checkedOffline: s3Checked, remaining: `${items.join('; ')}. ${s3Pending}` };
  } else {
    s3 = { number: 3, id: 'configuration-isolation', name: 'Dedicated configuration and isolation', status: 'COMPLETE_OFFLINE', checkedOffline: s3Checked, remaining: s3Pending };
  }

  const s4: StageReport = { number: 4, id: 'authentication', name: 'Authentication', status: 'NOT_VERIFIED', checkedOffline: 'Nothing: no sign-in, status or whoami command was run, and no credential store was read.', remaining: 'A separately authorized, non-model provider command run with the dedicated home (after stages 1 to 3 and an approved execution identity).' };
  const envText = billing.status === 'CLEAR' ? 'CLEAR (no blocking variable names)' : `CONFLICT (${listNames(billing.blockingNames)})`;
  const s5: StageReport = {
    number: 5,
    id: 'billing-subscription',
    name: 'Billing and subscription eligibility',
    status: 'NOT_VERIFIED',
    checkedOffline: `Local environment-variable names only: ${envText}; values never read. This is NOT account-side billing verification.`,
    remaining: 'Account-side billing settings (credits, pay-as-you-go or overage, API keys on the account) and subscription eligibility for headless use: Eric confirms in each provider account; behaviour is observed only in an authorized M0B run.',
  };
  const s6: StageReport = { number: 6, id: 'live-m0b', name: 'Live M0B verification', status: 'NOT_AUTHORIZED', checkedOffline: 'Nothing: no provider was started.', remaining: 'M0B is NOT AUTHORIZED. It needs Eric\'s explicit authorization and an approved call budget.' };
  return [s1, s2, s3, s4, s5, s6];
}
