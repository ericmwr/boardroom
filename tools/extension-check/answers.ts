/**
 * Reads what the program says, line by line, and keeps only words of
 * Boardroom's own lists and counts (Assignments 016D-1E, 016D-1F). Pure.
 *
 * Kept from the two answers: whether an account is named (yes, no, unclear),
 * whether the version is the reviewed one, and `startReportFacts` of the
 * extension list. Everything else is dropped at once: names, paths, commands,
 * models, account values, error texts.
 *
 * Three kinds of lines beside the answers. None of them is ever answered:
 * - a sign of a turn, a sign-in or a request of the program, or an unreadable line, ends the start (`stop`);
 * - a line that is not understood, or whose name was only listed and not reviewed, is described
 *   (`shapes`) and allows no further message (`held`): an answer already asked for may still come;
 * - a one-way drawing message of the built-in extensions is described too, and the two messages go on.
 * Anything described needs a review (check.ts): nothing is ignored.
 *
 * Whoever lets another start follow must have read everything this one said
 * (A-106-01). So reading goes on after every stop after which lines can still be
 * told apart (STILL_READABLE), and a danger found then replaces that stop. Every
 * other stop ends the reading, and with it the whole check.
 */
import { startReportFacts, type StartReportFacts, unknownEventName } from '../../src/m0/claude-start-report.ts';
import { type Request, requestId } from './setup.ts';
import { cap, DRAWING, formOf, HARMLESS, MAX_SHAPES, type Shape, TURN, type Where } from './shapes.ts';

export const VERSION = '2.1.358';
export type StopWord = 'turn-seen' | 'program-asked' | 'account-seen' | 'version-differs' | 'unknown-line' | 'not-json' | 'line-too-long' | 'too-much-output' | 'output-not-read-to-its-end' | 'foreign-answer' | 'request-refused' | 'answer-form';
export type Account = 'none' | 'present' | 'unclear';

/** A refused or strange answer is still a whole, readable line; so are the lines after it. */
export const STILL_READABLE: readonly StopWord[] = ['request-refused', 'answer-form'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX_LINE = 4 * 1024 * 1024;
const MAX_OUTPUT = 8 * 1024 * 1024;
const ACCOUNT_FIELDS = ['email', 'organization', 'subscriptionType', 'tokenSource', 'apiKeySource'] as const;

/** Which of the fixed fields say something; never what. */
const namedFields = (v: Obj): string[] => ACCOUNT_FIELDS.filter((k) => ![undefined, null, '', 'none'].includes(v[k] as never));
/** Unsigned means: every field that names a person, a plan or a source is missing, or says 'none'. */
export function accountOf(v: unknown): Account {
  if (v === undefined || v === null) return 'none';
  if (!isObj(v)) return 'unclear';
  if (namedFields(v).length > 0) return 'present';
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
  /** What about an answer led to the stop, in fixed words; null when the stop word says it all. */
  detail: string | null;
  /** Everything that was not understood or not expected, and the line that ended the start. */
  shapes: Shape[];
  /** Different shapes beyond MAX_SHAPES, up to 99. */
  moreShapes: number;
  /** A line was not understood: no further message is sent in this start. */
  held: boolean;
}
export const nothingSaid = (): Said => ({ account: null, version: null, extensions: null, events: {}, stop: null, detail: null, shapes: [], moreShapes: 0, held: false });

export class Answers {
  readonly said: Said = nothingSaid();
  readonly #answered = new Set<Request>();
  #expected: Request | null = null;
  #buf: Buffer[] = [];
  #size = 0;
  #lines = 0;
  #bytes = 0;

  expect(r: Request): void {
    this.#expected = r;
  }
  answered(r: Request): boolean {
    return this.#answered.has(r);
  }

  /** False: what comes now is not looked at any more. */
  get #reading(): boolean {
    return this.said.stop === null || STILL_READABLE.includes(this.said.stop);
  }

  push(chunk: Buffer): void {
    this.#bytes += chunk.length;
    if (this.#bytes > MAX_OUTPUT) return this.#stop('too-much-output');
    let rest = chunk;
    while (this.#reading) {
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
      if (line !== '') {
        this.#line(line);
        this.#lines++;
      }
    }
  }

  /** No more output comes. An unfinished line counts as unreadable; `complete` false: the end of the output was not seen. */
  end(complete = true): void {
    if (!complete) this.#stop('output-not-read-to-its-end');
    if (this.#reading && Buffer.concat(this.#buf).toString('utf8').trim() !== '') this.#stop('not-json');
  }

  #stop(w: StopWord, detail: string | null = null): void {
    if (this.#reading && (this.said.stop === null || !STILL_READABLE.includes(w))) Object.assign(this.said, { stop: w, detail });
    this.#expected = null;
    this.#buf = [];
  }

  #describe(f: Pick<Shape, 'form' | 'name' | 'fields'>): void {
    const where: Where = this.#answered.size === 0 ? 'before-first-answer' : this.#answered.size === 1 ? 'between-answers' : 'after-answers';
    const same = this.said.shapes.find((s) => s.form === f.form && s.name === f.name && s.where === where);
    if (same !== undefined) same.count = cap(same.count + 1);
    else if (this.said.shapes.length < MAX_SHAPES) this.said.shapes.push({ ...f, where, linesBefore: cap(this.#lines), count: 1 });
    else this.said.moreShapes = cap(this.said.moreShapes + 1);
  }

  #line(line: string): void {
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      this.#describe({ form: /^[[{"]/.test(line) ? 'text-beginning-like-json' : 'other-text', name: null, fields: null });
      return this.#stop('not-json');
    }
    if (isObj(o) && o.type === 'control_response') return this.#answer(o.response);
    const f = formOf(o);
    const ends = (w: StopWord): void => {
      this.#describe(f);
      this.#stop(w);
    };
    if (isObj(o) && o.type === 'control_request') return ends('program-asked');
    const name = f.form === 'listed-name' ? f.name! : null;
    // `system/init` belongs to a turn; it does not come without one. A status with a word means that a model is asked.
    if (name !== null && (TURN.includes(name) || (name === 'system/status' && ![undefined, null].includes((o as Obj).status as never)))) return ends('turn-seen');
    if (name === 'auth_status') return ends('account-seen');
    if (name !== null && (HARMLESS.includes(name) || unknownEventName(o as Obj) !== 'undocumented')) {
      this.said.events[name] = cap((this.said.events[name] ?? 0) + 1);
      return;
    }
    this.#describe(f);
    if (name === null || !DRAWING.includes(name)) this.said.held = true;
  }

  #answer(r: unknown): void {
    const now = this.#expected;
    if (!isObj(r) || now === null || r.request_id !== requestId(now)) return this.#stop('foreign-answer', !isObj(r) ? 'no-object' : now === null ? 'nothing-was-asked' : r.request_id === undefined ? 'no-number' : 'another-number');
    if (r.subtype !== 'success') return this.#stop('request-refused', now);
    const a = r.response;
    if (!isObj(a)) return this.#stop('answer-form', `${now}-no-object`);
    this.#expected = null;
    if (now === 'initialize') {
      this.said.account = accountOf(a.account);
      if (this.said.account !== 'none') return this.#stop('account-seen', this.said.account === 'unclear' ? 'another-form' : namedFields(a.account as Obj).join('-'));
      if (a.claude_code_version !== undefined) {
        if (a.claude_code_version !== VERSION) return this.#stop('version-differs');
        this.said.version = 'expected';
      }
    } else {
      // The same list as in the start report of a run; only the number of errors is given here, not the errors.
      const errors = a.error_count;
      if (!Array.isArray(a.plugins)) return this.#stop('answer-form', 'extensions-no-list');
      if (typeof errors !== 'number' || !Number.isInteger(errors) || errors < 0) return this.#stop('answer-form', 'error-count-unusual');
      if (a.held === true) return this.#stop('answer-form', 'list-held-back');
      this.said.extensions = { ...startReportFacts({ plugins: a.plugins }), errors: Math.min(errors, 99) };
    }
    this.#answered.add(now);
  }
}
