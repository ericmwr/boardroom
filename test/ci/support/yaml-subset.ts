/**
 * Strict YAML subset reader for the static workflow policy tests
 * (Assignment 005B.3F.3E). No dependency is added for YAML.
 *
 * It accepts only the small, unambiguous subset the Boardroom workflow is
 * written in and REFUSES everything else, so a construct it does not
 * understand can never be read silently in a different way than GitHub
 * reads it:
 *
 * - block mappings (`key: value`, `key:` followed by a deeper block) with
 *   plain keys `[A-Za-z0-9_][A-Za-z0-9_.-]*`; duplicate keys are refused;
 * - block sequences (`- item`, including `- key: value` mappings), indented
 *   deeper than their parent key;
 * - plain scalars and single-quoted scalars, kept as strings (no type
 *   resolution: `30`, `false` and `24.24.0` stay text);
 * - literal block scalars introduced by a bare `|` (clip chomping);
 * - full-line comments and ` #` trailing comments outside quotes.
 *
 * Refused: tabs, a byte order mark, a lone carriage return, document
 * markers and directives, flow collections, anchors, aliases, tags,
 * double-quoted scalars, folded or chomping-modified block scalars, empty
 * (null) values, complex keys, multi-line plain scalars, and plain scalars
 * containing `: `. CRLF line endings are read as LF (a Windows checkout may
 * convert them).
 */

export type YamlValue = string | YamlValue[] | YamlMap;
export interface YamlMap { readonly [key: string]: YamlValue }

export class YamlSubsetError extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(`line ${line}: ${message}`);
    this.name = 'YamlSubsetError';
    this.line = line;
  }
}

interface Line { no: number; indent: number; text: string; raw: string }

const KEY = /^([A-Za-z0-9_][A-Za-z0-9_.-]*):(?: (.*))?$/;

export function isMap(v: YamlValue | undefined): v is YamlMap {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseYamlSubset(source: string): YamlMap {
  if (source.startsWith('\uFEFF')) throw new YamlSubsetError('a byte order mark is not accepted', 1);
  const text = source.replace(/\r\n/g, '\n');
  if (text.includes('\r')) throw new YamlSubsetError('a carriage return outside a CRLF line ending is not accepted', 1);
  const rawLines = text.split('\n');
  const lines: Line[] = rawLines.map((raw, i) => {
    if (raw.includes('\t')) throw new YamlSubsetError('tab characters are not accepted', i + 1);
    const indent = raw.length - raw.trimStart().length;
    return { no: i + 1, indent, text: raw.slice(indent), raw };
  });
  const p = new Parser(lines);
  const root = p.parseRoot();
  return root;
}

function isSkippable(l: Line): boolean {
  return l.text === '' || l.text.startsWith('#');
}

class Parser {
  private i = 0;
  private readonly lines: Line[];
  constructor(lines: Line[]) { this.lines = lines; }

  parseRoot(): YamlMap {
    this.skip();
    const first = this.peek();
    if (first === undefined) throw new YamlSubsetError('the document is empty', 1);
    if (first.indent !== 0) throw new YamlSubsetError('the document must start at column 0', first.no);
    for (const l of this.lines) {
      if (l.indent === 0 && /^(---|\.\.\.)(\s|$)/.test(l.text)) throw new YamlSubsetError('document markers are not accepted', l.no);
      if (l.indent === 0 && l.text.startsWith('%')) throw new YamlSubsetError('directives are not accepted', l.no);
    }
    const v = this.parseBlock(0);
    this.skip();
    const rest = this.peek();
    if (rest !== undefined) throw new YamlSubsetError('unexpected content after the document', rest.no);
    if (!isMap(v)) throw new YamlSubsetError('the document must be a mapping', first.no);
    return v;
  }

  private peek(): Line | undefined { return this.lines[this.i]; }

  private skip(): void {
    while (this.i < this.lines.length && isSkippable(this.lines[this.i]!)) this.i++;
  }

  private parseBlock(indent: number): YamlValue {
    this.skip();
    const l = this.peek();
    if (l === undefined) throw new YamlSubsetError('a value is missing at the end of the document', this.lines.length);
    if (l.indent !== indent) throw new YamlSubsetError(`expected indentation ${indent}, found ${l.indent}`, l.no);
    if (l.text === '-' || l.text.startsWith('- ')) return this.parseSequence(indent);
    if (KEY.test(l.text)) return this.parseMapping(indent);
    throw new YamlSubsetError('a block must be a mapping or a sequence', l.no);
  }

  private parseMapping(indent: number): YamlMap {
    const out: Record<string, YamlValue> = Object.create(null) as Record<string, YamlValue>;
    for (;;) {
      this.skip();
      const l = this.peek();
      if (l === undefined || l.indent < indent) break;
      if (l.indent > indent) throw new YamlSubsetError('unexpected indentation inside a mapping', l.no);
      if (l.text === '-' || l.text.startsWith('- ')) throw new YamlSubsetError('a sequence item where a mapping key was expected', l.no);
      const m = KEY.exec(l.text);
      if (m === null) throw new YamlSubsetError('not a "key: value" line of the accepted subset', l.no);
      const key = m[1]!;
      if (Object.prototype.hasOwnProperty.call(out, key)) throw new YamlSubsetError(`duplicate key "${key}"`, l.no);
      const rest = m[2];
      this.i++;
      if (rest === undefined || rest.trim() === '' || rest.trimStart().startsWith('#')) {
        this.skip();
        const next = this.peek();
        if (next === undefined || next.indent <= indent) throw new YamlSubsetError(`key "${key}" has an empty (null) value, which is not accepted`, l.no);
        out[key] = this.parseBlock(next.indent);
      } else if (rest === '|') {
        out[key] = this.parseLiteral(indent, l.no);
      } else {
        out[key] = parseScalar(rest, l.no);
      }
    }
    return out;
  }

  private parseSequence(indent: number): YamlValue[] {
    const out: YamlValue[] = [];
    for (;;) {
      this.skip();
      const l = this.peek();
      if (l === undefined || l.indent < indent) break;
      if (l.indent > indent) throw new YamlSubsetError('unexpected indentation inside a sequence', l.no);
      if (!(l.text === '-' || l.text.startsWith('- '))) throw new YamlSubsetError('a mapping key where a sequence item was expected', l.no);
      if (l.text === '-' || l.text.slice(2).trim() === '') throw new YamlSubsetError('empty sequence items are not accepted', l.no);
      const content = l.text.slice(2);
      if (content.startsWith(' ')) throw new YamlSubsetError('a sequence item must have exactly one space after "-"', l.no);
      if (KEY.test(content)) {
        // Re-read the item as a mapping whose first key sits two columns in.
        this.lines[this.i] = { no: l.no, indent: indent + 2, text: content, raw: l.raw };
        out.push(this.parseMapping(indent + 2));
      } else if (content === '-' || content.startsWith('- ')) {
        throw new YamlSubsetError('nested inline sequences are not accepted', l.no);
      } else {
        this.i++;
        out.push(parseScalar(content, l.no));
        this.skip();
        const next = this.peek();
        if (next !== undefined && next.indent > indent) throw new YamlSubsetError('multi-line scalars are not accepted', next.no);
      }
    }
    return out;
  }

  private parseLiteral(parentIndent: number, no: number): string {
    const body: Line[] = [];
    while (this.i < this.lines.length) {
      const l = this.lines[this.i]!;
      if (l.text !== '' && l.indent <= parentIndent) break;
      body.push(l);
      this.i++;
    }
    const firstContent = body.find((l) => l.text !== '');
    if (firstContent === undefined) throw new YamlSubsetError('an empty literal block is not accepted', no);
    const ci = firstContent.indent;
    const out: string[] = [];
    for (const l of body) {
      if (l.text === '') { out.push(l.raw.length > ci ? l.raw.slice(ci) : ''); continue; }
      if (l.indent < ci) throw new YamlSubsetError('a literal block line is indented less than its first line', l.no);
      out.push(l.raw.slice(ci));
    }
    while (out.length > 0 && out[out.length - 1] === '') out.pop();
    return `${out.join('\n')}\n`;
  }
}

function parseScalar(input: string, no: number): string {
  let s = input;
  if (s.startsWith("'")) {
    let j = 1;
    let v = '';
    for (;;) {
      if (j >= s.length) throw new YamlSubsetError('an unterminated single-quoted scalar', no);
      const c = s[j]!;
      if (c === "'") {
        if (s[j + 1] === "'") { v += "'"; j += 2; continue; }
        break;
      }
      v += c;
      j++;
    }
    const after = s.slice(j + 1);
    if (after !== '' && !after.startsWith(' #')) throw new YamlSubsetError('text after a single-quoted scalar', no);
    return v;
  }
  const hash = s.indexOf(' #');
  if (hash >= 0) s = s.slice(0, hash);
  s = s.trimEnd();
  if (s === '') throw new YamlSubsetError('an empty value is not accepted', no);
  if (/^[[\]{}&*!|>%@`"?,#-]/.test(s) && !/^-[0-9]/.test(s)) throw new YamlSubsetError(`plain scalars may not start with "${s[0]}" in the accepted subset`, no);
  if (s.includes(': ') || s.endsWith(':')) throw new YamlSubsetError('plain scalars may not contain ": " in the accepted subset', no);
  if (s.includes('#') && /(^|\s)#/.test(s)) throw new YamlSubsetError('ambiguous comment in a plain scalar', no);
  return s;
}
