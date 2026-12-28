/** What a Council says about itself and how earlier answers are quoted (Assignment 014A). Pure functions only. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SYNTHESIS_SECTIONS } from '../../src/app/plan.ts';
import { COUNCIL_EXAMPLE, councilExampleReply } from '../../src/app/providers/council-example.ts';
import { readSynthesis } from '../../src/app/synthesis.ts';

const TURNS = [['codex', 'independent'], ['claude', 'independent'], ['grok', 'independent'], ['grok', 'critique'], ['claude', 'rebuttal'], ['codex', 'summary']] as const;

test('M1-46 a synthesis is only repeated: its own final statement and the headings it has; nothing is guessed', () => {
  const full = SYNTHESIS_SECTIONS.map((s) => `## ${s}\n\ntext`).join('\n\n');
  assert.deepEqual(readSynthesis(`${full}\n\nUnresolved disagreement: yes`), { disagreement: 'yes', missingSections: [] });
  assert.equal(readSynthesis(`${full}\n\nUnresolved disagreement: none reported`).disagreement, 'none-reported');
  assert.deepEqual(readSynthesis('Everybody agrees.'), { disagreement: 'not-stated', missingSections: [...SYNTHESIS_SECTIONS] });
});

test('M1-47 the demonstration Council has six labelled replies, all seven sections and an open disagreement', () => {
  const replies = TURNS.map(([speaker, role]) => councilExampleReply(speaker, role, COUNCIL_EXAMPLE.question));
  for (const r of replies) assert.match(r ?? '', /simulated example/i);
  assert.equal(new Set(replies).size, 6);
  assert.deepEqual(readSynthesis(replies[5]!), { disagreement: 'yes', missingSections: [] });
  assert.equal(councilExampleReply('codex', 'independent', 'Another question'), undefined);
});
