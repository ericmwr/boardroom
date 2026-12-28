/**
 * Renders the parsed Markdown subset as React elements with text children only
 * (Assignment 007A). Never uses dangerouslySetInnerHTML; untrusted text stays inert.
 */
import { useState, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from './markdown.ts';
import { Check, Copy } from './icons.tsx';

function inline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return n.v;
      case 'br':
        return <br key={i} />;
      case 'code':
        return <code key={i} className="md-icode">{n.v}</code>;
      case 'b':
        return <strong key={i}>{inline(n.c)}</strong>;
      case 'i':
        return <em key={i}>{inline(n.c)}</em>;
    }
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function CopyButton({ text, label, what }: { text: string; label: string; what: string }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  return (
    <button
      type="button"
      className="md-copy"
      onClick={() => {
        void copyText(text).then((ok) => {
          setCopied(ok ? 'ok' : 'fail');
          setTimeout(() => setCopied('idle'), 1600);
        });
      }}
      aria-label={what}
    >
      {copied === 'ok' ? <Check /> : <Copy />}
      <span>{copied === 'ok' ? 'Copied' : copied === 'fail' ? 'Copy failed' : label}</span>
    </button>
  );
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span>{lang === '' ? 'code' : lang}</span>
        <CopyButton text={code} label="Copy" what="Copy code" />
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}

function block(b: Block, i: number): ReactNode {
  switch (b.t) {
    case 'p':
      return <p key={i}>{inline(b.c)}</p>;
    case 'h': {
      const level = Math.min(6, b.level + 2);
      const Tag = `h${level}` as 'h3' | 'h4' | 'h5' | 'h6';
      return <Tag key={i} className="md-h">{inline(b.c)}</Tag>;
    }
    case 'code':
      return <CodeBlock key={i} lang={b.lang} code={b.v} />;
    case 'ul':
      return <ul key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ul>;
    case 'ol':
      return <ol key={i} start={b.start}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</ol>;
    case 'quote':
      return <blockquote key={i}>{b.c.map(block)}</blockquote>;
    case 'hr':
      return <hr key={i} />;
  }
}

export function Markdown({ text }: { text: string }) {
  return <div className="md">{parseMarkdown(text).map(block)}</div>;
}
