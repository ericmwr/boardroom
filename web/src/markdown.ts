/**
 * A small Markdown subset parser for agent replies (Assignment 007A).
 *
 * Output is a plain data tree that the React renderer turns into elements with
 * text children only, so untrusted text can never become markup, script, a
 * link or an image: links and images stay visible as their literal text and
 * raw HTML is shown as text. Supported: paragraphs with line breaks, headings,
 * bullet and numbered lists, block quotes, horizontal rules, fenced code
 * blocks, inline code, bold and italic.
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'b'; c: Inline[] }
  | { t: 'i'; c: Inline[] }
  | { t: 'br' };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'ul'; items: Inline[][] }
  | { t: 'ol'; start: number; items: Inline[][] }
  | { t: 'quote'; c: Block[] }
  | { t: 'hr' };

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_+.#-]{0,32})\s*$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const BULLET = /^ {0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^ {0,3}(\d{1,9})[.)]\s+(.*)$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;

/** Parses inline emphasis and code spans. Unmatched markers stay as literal text. */
export function parseInline(src: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = (): void => {
    if (text.length > 0) out.push({ t: 'text', v: text });
    text = '';
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\n') {
      flush();
      out.push({ t: 'br' });
      i++;
      continue;
    }
    if (ch === '\\' && i + 1 < src.length && /[\\`*_#>[\]()!~-]/.test(src[i + 1]!)) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      let n = 1;
      while (src[i + n] === '`') n++;
      const fence = '`'.repeat(n);
      const end = src.indexOf(fence, i + n);
      if (end > i + n - 1 && end !== -1) {
        flush();
        out.push({ t: 'code', v: src.slice(i + n, end).replace(/^ (.*) $/, '$1') });
        i = end + n;
        continue;
      }
      text += fence;
      i += n;
      continue;
    }
    if (depth < 4 && (ch === '*' || ch === '_')) {
      const strong = src[i + 1] === ch;
      const marker = strong ? ch + ch : ch;
      const start = i + marker.length;
      const end = src.indexOf(marker, start + 1);
      const inner = end === -1 ? '' : src.slice(start, end);
      const wordInside = ch === '_' && !strong && /\w/.test(src[i - 1] ?? '');
      if (end !== -1 && inner.trim().length > 0 && !/^\s/.test(inner) && !/\s$/.test(inner) && !inner.includes('\n\n') && !wordInside) {
        flush();
        out.push({ t: strong ? 'b' : 'i', c: parseInline(inner, depth + 1) });
        i = end + marker.length;
        continue;
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = (): void => {
    if (para.length > 0) blocks.push({ t: 'p', c: parseInline(para.join('\n')) });
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence !== null) {
      endPara();
      const marker = fence[1]!;
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trimStart().startsWith(marker[0]!.repeat(marker.length))) body.push(lines[i++]!);
      i++; // closing fence (or end of text: an unclosed fence runs to the end)
      blocks.push({ t: 'code', lang: fence[2] ?? '', v: body.join('\n') });
      continue;
    }
    if (line.trim() === '') {
      endPara();
      i++;
      continue;
    }
    if (RULE.test(line)) {
      endPara();
      blocks.push({ t: 'hr' });
      i++;
      continue;
    }
    const h = HEADING.exec(line);
    if (h !== null) {
      endPara();
      blocks.push({ t: 'h', level: h[1]!.length as 1 | 2 | 3 | 4 | 5 | 6, c: parseInline(h[2]!) });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      endPara();
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) body.push(QUOTE.exec(lines[i++]!)![1]!);
      blocks.push({ t: 'quote', c: parseMarkdown(body.join('\n')) });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (bullet !== null || numbered !== null) {
      endPara();
      const ordered = numbered !== null && bullet === null;
      const re = ordered ? NUMBERED : BULLET;
      const items: string[] = [];
      while (i < lines.length) {
        const m = re.exec(lines[i]!);
        if (m !== null) {
          items.push(ordered ? m[2]! : m[1]!);
          i++;
        } else if (items.length > 0 && /^\s{2,}\S/.test(lines[i]!) && !FENCE.test(lines[i]!)) {
          items[items.length - 1] += `\n${lines[i]!.trim()}`;
          i++;
        } else break;
      }
      const parsed = items.map((x) => parseInline(x));
      blocks.push(ordered ? { t: 'ol', start: Number(numbered![1]), items: parsed } : { t: 'ul', items: parsed });
      continue;
    }
    para.push(line);
    i++;
  }
  endPara();
  return blocks;
}
