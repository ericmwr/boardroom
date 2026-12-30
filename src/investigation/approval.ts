/**
 * What Eric approves for one investigation (Assignment 016D-1; specification
 * 0.4, WFL-1, PRM-2, BUD-2). Pure. The text is stored unchanged with the
 * investigation; the Reader compares the facts behind it at every call. It
 * contains no path of this PC.
 */
import type { SnapshotFacts } from '../projects/snapshot-store.ts';
import { INVESTIGATION_INSTRUCTIONS } from './instructions.ts';
import type { InvestigationLimits } from './limits.ts';
import { TOOL_DEFINITIONS } from './tools.ts';
import type { InvestigationProviderId } from './records.ts';

export const COMPANY: Readonly<Record<InvestigationProviderId, string>> = { claude: 'Anthropic', codex: 'OpenAI', grok: 'xAI' };

export interface ApprovalFacts {
  question: string;
  projectName: string;
  snapshot: SnapshotFacts;
  provider: InvestigationProviderId;
  program: string;
  model: string;
  limits: InvestigationLimits;
}

export function approvalText(f: ApprovalFacts): string {
  const { limits: l, snapshot: s } = f;
  return [
    `One investigation by ${f.program}, model ${f.model}. It uses one launch of the program.`,
    `Project: ${f.projectName}. Source: ${s.source}. Snapshot ${s.number}, made ${s.madeAt}, ${s.files} files, ${s.textBytes} bytes, identity ${s.identity}.`,
    `${f.program} decides itself which parts it reads. Any text of this snapshot can be sent to ${COMPANY[f.provider]}, up to the limit below. What was sent cannot be taken back, and ${COMPANY[f.provider]} may keep it.`,
    `It can use only these read-only tools: ${Object.keys(TOOL_DEFINITIONS).join(', ')}.`,
    `Limits: ${l.steps} uses of a tool, ${l.textBytes} bytes of project text in total, ${l.resultBytes} bytes for one result, ${l.seconds} seconds. Nothing in a text or an answer can raise them. No repetition and no replacement.`,
    'The program starts in an empty private folder. It gets no folder of the project.',
    '',
    'Fixed instructions:',
    INVESTIGATION_INSTRUCTIONS,
    '',
    'Question:',
    f.question,
  ].join('\n');
}
