/** Watches the output of a running investigation (Assignment 016D-1). Pure: it decides nothing about files, starts nothing and keeps no text. */
import { InvestigationReport } from '../m0/claude-investigation.ts';
import type { StartReportFacts } from '../m0/claude-start-report.ts';
import { isPinnedModel } from './arguments.ts';

const MAX_WATCHED_LINE = 1024 * 1024;

/**
 * Reads the running program's report line by line with the same rules as the
 * final check. Anything foreign ends the investigation at once instead of after
 * the answer.
 */
export class OutputWatch {
  readonly #report = new InvestigationReport();
  readonly #decoder = new TextDecoder();
  readonly #model: string;
  readonly #on: { checked: () => void; foreign: (code: string) => void; finished: () => void };
  #rest = '';
  #checked = false;
  #over = false;

  constructor(model: string, on: { checked: () => void; foreign: (code: string) => void; finished: () => void }) {
    this.#model = model;
    this.#on = on;
  }

  /** What the first report said about extensions; null when no such report came. */
  get start(): StartReportFacts | null {
    return this.#report.start;
  }

  get unknownEvent(): string | null {
    return this.#report.unknownEvent;
  }

  push(chunk: Uint8Array): void {
    if (this.#over) return;
    this.#rest += this.#decoder.decode(chunk, { stream: true });
    for (let i = this.#rest.indexOf('\n'); i >= 0 && !this.#over; i = this.#rest.indexOf('\n')) {
      const line = this.#rest.slice(0, i);
      this.#rest = this.#rest.slice(i + 1);
      this.#line(line);
    }
    if (this.#rest.length > MAX_WATCHED_LINE) this.#stop('output-malformed');
  }

  #stop(code: string): void {
    this.#over = true;
    this.#on.foreign(code);
  }

  #line(line: string): void {
    this.#report.line(line);
    const p = this.#report.problem;
    // After the result line the program has finished by itself; the final check decides.
    if (this.#report.result !== null) {
      this.#over = true;
      return this.#on.finished();
    }
    if (p !== null) return this.#stop(p);
    if (!this.#checked && this.#report.initSeen) {
      if (this.#report.model === null || !isPinnedModel(this.#report.model, this.#model)) return this.#stop('model-not-approved');
      this.#checked = true;
      this.#on.checked();
    }
  }
}
