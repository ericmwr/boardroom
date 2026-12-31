/**
 * Reads what the program says, line by line, and keeps only words of
 * Boardroom's own lists and counts (Assignment 016D-1E). Pure.
 *
 * Kept from the two answers: whether an account is named (yes, no, unclear),
 * whether the version is the reviewed one, and `startReportFacts` of the
 * extension list. Everything else is dropped at once: names, paths, commands,
 * models, account values, error texts.
 *
 * The first thing that does not belong to a check without a question ends the
 * start (`stop`): a sign of a turn, a request of the program, an account, an
 * unknown line. Nothing is ever answered.
 */
import { startReportFacts, type StartReportFacts, unknownEventName } from '../../src/m0/claude-start-report.ts';
import { type Request, requestId } from './setup.ts';

export const VERSION = '2.1.358';
export type StopWord = 'turn-seen' | 'program-asked' | 'account-seen' | 'version-differs' | 'unknown-line' | 'not-json' | 'line-too-long' | 'foreign-answer' | 'request-refused' | 'answer-form';
export type Account = 'none' | 'present' | 'unclear';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX_LINE = 4 * 1024 * 1024;
const TURN: readonly unknown[] = ['assistant', 'user', 'result', 'stream_event', 'rate_limit_event', 'tool_progress', 'tool_use_summary'];
/** Allowed beside the answers; counted under these words. */
const HARMLESS: readonly string[] = ['keep_alive', 'system/status'];

/** Unsigned means: every field that names a person, a plan or a source is missing, or says 'none'. */
export function accountOf(v: unknown): Account {
  if (v === undefined || v === null) return 'none';
  if (!isObj(v)) return 'unclear';
  const values = ['email', 'organization', 'subscriptionType', 'tokenSource', 'apiKeySource'].map((k) => v[k]).filter((x) => x !== undefined && x !== null && x !== '' && x !== 'none');
  if (values.length > 0) return 'present';
  return v.apiProvider === undefined || v.apiProvider === 'firstParty' ? 'none' : 'unclear';
}

export interface Said {
  account: Account | null;
  /** Null: the answer names no version. */
  version: 'expected' | null;
  extensions: StartReportFacts | null;
  /** Documented events beside the answers, by their public names, with counts. */
  events: Record<string, number>;
  stop: StopWord | null;
}

export class Answers {
  readonly said: Said = { account: null, version: null, extensions: null, events: {}, stop: null };
  readonly #answered = new Set<Request>();
  #expected: Request | null = null;
  #buf: Buffer[] = [];
  #size = 0;

  expect(r: Request): void {
    this.#expected = r;
  }
  answered(r: Request): boolean {
    return this.#answered.has(r);
  }

  push(chunk: Buffer): void {
    let rest = chunk;
    while (this.said.stop === null) {
      const nl = rest.indexOf(0x0a);
      const part = nl < 0 ? rest : rest.subarray(0, nl);
      this.#size += part.length;
      if (this.#size > MAX_LINE) return this.#stop('line-too-long');
      this.#buf.push(part);
      if (nl < 0) return;
      const line = Buffer.concat(this.#buf).toString('utf8').trim();
      this.#buf = [];
      this.#size = 0;
      rest = rest.subarray(nl + 1);
      if (line !== '') this.#line(line);
    }
  }

  /** The output has ended: an unfinished line counts as unreadable. */
  end(): void {
    if (this.said.stop === null && Buffer.concat(this.#buf).toString('utf8').trim() !== '') this.#stop('not-json');
  }

  #stop(w: StopWord): void {
    this.said.stop ??= w;
    this.#buf = [];
  }

  #line(line: string): void {
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      return this.#stop('not-json');
    }
    if (!isObj(o)) return this.#stop('unknown-line');
    if (o.type === 'control_response') return this.#answer(o.response);
    if (o.type === 'control_request') return this.#stop('program-asked');
    // `system/init` belongs to a turn; it does not come without one.
    if (TURN.includes(o.type) || (o.type === 'system' && o.subtype === 'init')) return this.#stop('turn-seen');
    const own = o.type === 'system' ? `system/${String(o.subtype)}` : o.type;
    const name = HARMLESS.find((h) => h === own) ?? unknownEventName(o);
    if (name === 'undocumented') return this.#stop('unknown-line');
    this.said.events[name] = Math.min((this.said.events[name] ?? 0) + 1, 99);
  }

  #answer(r: unknown): void {
    const now = this.#expected;
    if (!isObj(r) || now === null || r.request_id !== requestId(now)) return this.#stop('foreign-answer');
    if (r.subtype !== 'success') return this.#stop('request-refused');
    const a = r.response;
    if (!isObj(a)) return this.#stop('answer-form');
    this.#expected = null;
    if (now === 'initialize') {
      this.said.account = accountOf(a.account);
      if (this.said.account !== 'none') return this.#stop('account-seen');
      if (a.claude_code_version !== undefined) {
        if (a.claude_code_version !== VERSION) return this.#stop('version-differs');
        this.said.version = 'expected';
      }
    } else {
      // The same list as in the start report of a run; only the number of errors is given here, not the errors.
      const errors = a.error_count;
      if (!Array.isArray(a.plugins) || typeof errors !== 'number' || !Number.isInteger(errors) || errors < 0 || a.held === true) return this.#stop('answer-form');
      this.said.extensions = { ...startReportFacts({ plugins: a.plugins }), errors: Math.min(errors, 99) };
    }
    this.#answered.add(now);
  }
}
