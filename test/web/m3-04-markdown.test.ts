/**
 * Safe Markdown subset of the browser client (Assignment 007A): untrusted text
 * can only become text nodes; markup, links and images stay literal text.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parseInline, parseMarkdown, type Block, type Inline } from '../../web/src/markdown.ts';
import { REPO } from './helpers.ts';

function texts(blocks: Block[]): string {
  const inl = (xs: Inline[]): string => xs.map((x) => (x.t === 'text' || x.t === 'code' ? x.v : x.t === 'br' ? '\n' : inl(x.c))).join('');
  return blocks.map((b) => (b.t === 'p' || b.t === 'h' ? inl(b.c) : b.t === 'code' ? b.v : b.t === 'ul' || b.t === 'ol' ? b.items.map(inl).join('|') : b.t === 'quote' ? texts(b.c) : '---')).join('\n');
}

test('M3-21 HTML, script, links and images remain literal text', () => {
  const src = '<script>alert(1)</script> <img src=x onerror=alert(2)> [click](javascript:alert(3)) ![i](http://x/y.png) <a href="x">a</a>';
  const b = parseMarkdown(src);
  assert.equal(b.length, 1);
  assert.equal(texts(b), src.replace(/\\/g, ''));
  const json = JSON.stringify(b);
  assert.doesNotMatch(json, /"t":"(a|img|link|html)"/);
});

test('M3-22 supported formatting: headings, lists, quotes, rules, emphasis, inline and fenced code (also unclosed)', () => {
  const b = parseMarkdown('# Title\n\nSome **bold** and *it* and `x < y`.\nNext line\n\n- one\n- two\n  continued\n\n3. three\n4. four\n\n> quoted\n\n---\n\n```ts\nconst a = "<b>";\n```\n\n```\nunclosed');
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'ul', 'ol', 'quote', 'hr', 'code', 'code']);
  assert.deepEqual((b[1] as { c: Inline[] }).c.map((x) => x.t), ['text', 'b', 'text', 'i', 'text', 'code', 'text', 'br', 'text']);
  assert.deepEqual((b[2] as { items: Inline[][] }).items.length, 2);
  assert.equal((b[3] as { start: number }).start, 3);
  assert.deepEqual(b[6], { t: 'code', lang: 'ts', v: 'const a = "<b>";' });
  assert.deepEqual(b[7], { t: 'code', lang: '', v: 'unclosed' });
  assert.deepEqual(parseInline('2 * 3 * 4 and snake_case_name'), [{ t: 'text', v: '2 * 3 * 4 and snake_case_name' }]);
});

test('M3-23 the client never injects HTML: no dangerouslySetInnerHTML, innerHTML or eval in web/src', () => {
  const dir = path.join(REPO, 'web', 'src');
  for (const f of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(text, /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/, f);
    assert.doesNotMatch(text, /<a\s|href=/, `${f}: no links built from content`);
  }
});
