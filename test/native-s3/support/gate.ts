/**
 * Authorization gate of the S3 native suite (Assignment 005B.3E, S3.4;
 * task sections 2, 7 and 9).
 *
 * The native suite runs only from its own command
 * (`npm run native:s3 -- --stage <A|B|C|D|E> ...`) and only after this gate.
 * 005B.3F.3A (A-028-03): every stage, read-only ones included, needs
 * POSITIVE evidence of that command: npm's lifecycle variables naming the
 * native:s3 script and its exact command line. Missing evidence refuses
 * (it never authorizes): Native Windows Regression Run 1 executed stage E
 * from inside `npm run test:all` because a test started the runner with
 * the lifecycle variable removed and the gate refused only a PRESENT,
 * different lifecycle event. Starting the file with node directly is no
 * longer a way to run a stage. Only `--list` (prints the inventory, runs
 * nothing, reads nothing of the environment) works without that evidence.
 * These checks keep ordinary tests and scripts from starting the suite by
 * accident; they are not a security boundary against code running as the
 * same user, which can set any variable it likes. Nothing in it runs on import:
 * the case modules export data and functions; the runner calls them only
 * with a `NativeAuthorization`, which only `evaluateGate` creates.
 *
 * Stages (the verification guide's stages):
 *   A  read-only source and binary identity (any platform)
 *   B  read-only environmental evidence through the probe (Windows)
 *   C  native fixtures with the private descriptor only (EC-3a; Windows):
 *      needs --confirm-native-run=<source fingerprint> AND (005B.3F.2,
 *      design R) --stage-c-private-creation-approved=<fingerprint>:<the
 *      test-variant helper's 16-character SHA-256 prefix>, both bound to the
 *      running code, the prefix equal to the test variant on disk, which
 *      must equal its pin. Under design R stage C starts the creating
 *      test-variant helper (one private run container, one private case
 *      base per case): that needs its own authorization (plan 005B.3F.1A
 *      section 2), and only the private descriptor (descriptor-guard.ts)
 *   D  permission-setting fixtures (EC-3b; Windows): needs
 *      --confirm-native-run=<fp> AND --e2ii-approved=<fp>, both equal to
 *      the fingerprint of the code that is running, AND a Stage C report
 *      for the same fingerprint that is the latest stage C evidence and
 *      passed completely and recorded the stage C private-creation
 *      authorization for the same helper identity (stage-c-evidence.ts,
 *      A-025-05 extended in 005B.3F.2); stage D creates its own fresh run
 *      container (never stage C's). The null-DACL
 *      variant is never created natively (A-025-03): no option exists that
 *      could enable it, and the suite refuses it below the gate as well
 *      (native-env.ts testVariantLauncher)
 *   E  read-only cleanup verification and report sanitization
 *
 * Refused in every stage: a run started by Node's test runner
 * (NODE_TEST_CONTEXT), by any npm script other than `native:s3`
 * (npm_lifecycle_event), WITHOUT npm's evidence of the native:s3 script
 * (npm_lifecycle_event and npm_lifecycle_script both absent, either
 * missing, or the script line not exactly NATIVE_COMMAND; 005B.3F.3A), with
 * an unknown or repeated option, or (stages B to E) on a platform other
 * than Windows. Binding the confirmations to
 * the source fingerprint means an approval given for one reviewed
 * revision never carries over to different code.
 *
 * Nothing here can be satisfied by `npm test`, `npm run test:all`,
 * `npm ci`/`npm install` (there are no install scripts) or test discovery.
 */

export type Stage = 'A' | 'B' | 'C' | 'D' | 'E';
export type Tier = 'read-only' | 'ec1' | 'ec3a' | 'ec3b';
export const STAGE_TIER: Readonly<Record<Stage, Tier>> = { A: 'read-only', B: 'ec1', C: 'ec3a', D: 'ec3b', E: 'read-only' };

/** The only npm script allowed to start the runner. */
export const NATIVE_SCRIPT = 'native:s3';
/** That script's command line in package.json (npm passes it as npm_lifecycle_script). */
export const NATIVE_COMMAND = 'node tools/native-s3/run.ts';

/**
 * 005B.3F.3A (A-028-03): positive evidence that `npm run native:s3` started
 * this process. Returns null when present, else the refusal reason. Absent
 * evidence is a refusal, never a pass.
 */
export function nativeInvocationRefusal(env: Readonly<Record<string, string | undefined>>): string | null {
  const life = env.npm_lifecycle_event;
  const script = env.npm_lifecycle_script;
  if (life === undefined && script === undefined) return `the native suite runs only from "npm run ${NATIVE_SCRIPT}"; this process was not started by npm (no npm lifecycle evidence), and a stage never runs without it`;
  if (life !== NATIVE_SCRIPT) return `the native suite runs only from "npm run ${NATIVE_SCRIPT}" (started from "${String(life ?? '(no lifecycle event)').slice(0, 40)}")`;
  if (script !== NATIVE_COMMAND) return `the native suite runs only from "npm run ${NATIVE_SCRIPT}": npm's script line is ${script === undefined ? 'missing' : 'not the native:s3 command'}`;
  return null;
}

declare const AUTH: unique symbol;
/** Proof that the gate passed for one stage and one fingerprint. Only evaluateGate creates it. */
export interface NativeAuthorization {
  readonly stage: Stage;
  readonly tier: Tier;
  readonly fingerprint: string;
  /** 005B.3F.2: stage C only, the private-creation authorization as given (recorded in gate.json). */
  readonly stageCPrivateCreation?: { readonly fingerprint: string; readonly testHelperSha256Prefix: string };
  readonly [AUTH]: true;
}

export interface GateInput {
  platform: NodeJS.Platform;
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  /** The source fingerprint of the running code (16 hex). */
  fingerprint: string;
  /** Stage D only (A-025-05): is the latest stage C evidence a complete pass for this fingerprint and the current binaries? */
  stageCPassed?: (fingerprint: string) => { ok: true } | { ok: false; reason: string };
  /** 005B.3F.2: the test-variant helper on disk (16-character SHA-256 prefix) and whether it equals its pin (stages C and D). */
  testHelper?: { sha256Prefix: string; pinMatches: boolean };
}

/**
 * Run options. keepGoing continues past an explicitly continuable
 * failure of one case (008F.1, support/failure-class.ts), never past a
 * safety-critical or unclassified failure, a harness error, a blocked precondition, an
 * unresolved process, an unsafe fixture boundary, a skipped or failed
 * cleanup or an unexpected leftover (A-025-06; run.ts stopReason and
 * continuationProblem).
 */
export interface RunOptions {
  keepGoing: boolean;
}

export type GateResult =
  | { ok: true; auth: NativeAuthorization; list: false; options: RunOptions }
  | { ok: true; list: true }
  | { ok: false; reason: string };

const KNOWN = new Set(['--stage', '--confirm-read-only', '--confirm-native-run', '--stage-c-private-creation-approved', '--e2ii-approved', '--list', '--keep-going']);
const HELPER_PREFIX = /^[0-9a-f]{16}$/;
const FP = /^[0-9a-f]{16}$/;

function parse(argv: readonly string[]): { ok: true; opts: Map<string, string | true> } | { ok: false; reason: string } {
  const opts = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = a.indexOf('=');
    const name = eq === -1 ? a : a.slice(0, eq);
    if (!KNOWN.has(name)) return { ok: false, reason: `unknown option ${JSON.stringify(a.slice(0, 40))}` };
    if (opts.has(name)) return { ok: false, reason: `option ${name} given twice` };
    if (eq !== -1) opts.set(name, a.slice(eq + 1));
    else if (name === '--stage') {
      const v = argv[i + 1];
      if (v === undefined) return { ok: false, reason: '--stage needs a value' };
      opts.set(name, v);
      i++;
    } else opts.set(name, true);
  }
  return { ok: true, opts };
}

export function evaluateGate(i: GateInput): GateResult {
  if (i.env.NODE_TEST_CONTEXT !== undefined) return { ok: false, reason: 'the native suite never runs under the Node.js test runner' };
  const life = i.env.npm_lifecycle_event;
  if (life !== undefined && life !== NATIVE_SCRIPT) return { ok: false, reason: `the native suite runs only from "npm run ${NATIVE_SCRIPT}" (started from "${life.slice(0, 40)}")` };
  const p = parse(i.argv);
  if (!p.ok) return p;
  const o = p.opts;
  if (o.has('--list')) {
    // Non-executing: prints the inventory definitions only (no stage, no report, no environment read).
    if (o.size !== 1) return { ok: false, reason: '--list takes no other option' };
    return { ok: true, list: true };
  }
  // A-028-03: every executable stage, A and E included, needs npm's positive evidence of native:s3.
  const inv = nativeInvocationRefusal(i.env);
  if (inv !== null) return { ok: false, reason: inv };
  const s = o.get('--stage');
  if (s !== 'A' && s !== 'B' && s !== 'C' && s !== 'D' && s !== 'E') return { ok: false, reason: 'choose exactly one stage: --stage A, B, C, D or E' };
  const stage: Stage = s;
  if (!FP.test(i.fingerprint)) return { ok: false, reason: 'the source fingerprint could not be computed' };
  const allowed: Record<Stage, string[]> = {
    A: ['--stage'],
    B: ['--stage', '--confirm-read-only'],
    C: ['--stage', '--confirm-native-run', '--stage-c-private-creation-approved', '--keep-going'],
    D: ['--stage', '--confirm-native-run', '--e2ii-approved', '--keep-going'],
    E: ['--stage'],
  };
  for (const k of o.keys()) if (!allowed[stage].includes(k)) return { ok: false, reason: `${k} does not apply to stage ${stage}` };
  if (stage !== 'A' && i.platform !== 'win32') return { ok: false, reason: `stage ${stage} runs on Windows only (this host is ${i.platform}); nothing was run` };
  if (stage === 'B' && o.get('--confirm-read-only') !== true) return { ok: false, reason: 'stage B needs --confirm-read-only' };
  if (stage === 'C' || stage === 'D') {
    const c = o.get('--confirm-native-run');
    if (typeof c !== 'string' || !FP.test(c)) return { ok: false, reason: `stage ${stage} needs --confirm-native-run=<the 16-character source fingerprint from stage A>` };
    if (c !== i.fingerprint) return { ok: false, reason: 'the confirmed fingerprint is not the fingerprint of the code that is running; nothing was run' };
  }
  let stageCPrivateCreation: NativeAuthorization['stageCPrivateCreation'];
  if (stage === 'C' || stage === 'D') {
    const h = i.testHelper;
    if (h === undefined || !HELPER_PREFIX.test(h.sha256Prefix) || !h.pinMatches) return { ok: false, reason: 'the test-variant helper on disk does not equal its pinned identity; nothing was run' };
  }
  if (stage === 'C') {
    const v = o.get('--stage-c-private-creation-approved');
    const m = typeof v === 'string' ? /^([0-9a-f]{16}):([0-9a-f]{16})$/.exec(v) : null;
    if (m === null) return { ok: false, reason: 'stage C needs --stage-c-private-creation-approved=<fingerprint>:<test-variant helper SHA-256 prefix>, given only after Eric approved the stage C private fixture creation for this revision and this helper' };
    if (m[1] !== i.fingerprint) return { ok: false, reason: 'the stage C private-creation approval names another fingerprint; nothing was run' };
    if (m[2] !== i.testHelper!.sha256Prefix) return { ok: false, reason: 'the stage C private-creation approval names another test-variant helper identity; nothing was run' };
    stageCPrivateCreation = Object.freeze({ fingerprint: m[1]!, testHelperSha256Prefix: m[2]! });
  }
  if (stage === 'D') {
    const e = o.get('--e2ii-approved');
    if (typeof e !== 'string' || !FP.test(e)) return { ok: false, reason: 'stage D needs --e2ii-approved=<fingerprint>, given only after Eric approved E-2 (ii) and the native run for this revision' };
    if (e !== i.fingerprint) return { ok: false, reason: 'the E-2 (ii) confirmation names another fingerprint; nothing was run' };
    const c = i.stageCPassed === undefined ? { ok: false as const, reason: 'no stage C evidence check' } : i.stageCPassed(i.fingerprint);
    if (!c.ok) return { ok: false, reason: `stage D needs the latest stage C run to be a complete pass for this fingerprint and these binaries (${c.reason}); nothing was run` };
  }
  const auth = Object.freeze({ stage, tier: STAGE_TIER[stage], fingerprint: i.fingerprint, ...(stageCPrivateCreation !== undefined ? { stageCPrivateCreation } : {}) }) as NativeAuthorization;
  ISSUED.add(auth);
  return { ok: true, auth, list: false, options: { keepGoing: o.get('--keep-going') === true } };
}

/** Authorizations issued by evaluateGate in this process (a cast object is never one of them). */
const ISSUED = new WeakSet<object>();

/** Throws unless the authorization was issued by the gate and allows the tier (case bodies call this first). */
export function requireTier(auth: NativeAuthorization | undefined, tier: Tier): void {
  if (auth === undefined || auth === null || !ISSUED.has(auth)) throw new Error('native case called without an authorization issued by the gate');
  if (auth.tier !== tier) throw new Error(`native case of tier ${tier} called under ${auth.tier}`);
}
