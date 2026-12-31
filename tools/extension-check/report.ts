/** The report of the extension check in plain words (Assignment 016D-1E): fixed text, counts and names of Boardroom's own lists only. */
import type { CheckResult, Start, Verdict } from './check.ts';
import { SETUP_TEXT } from './setup.ts';

const VERDICTS: Readonly<Record<Verdict, string>> = {
  SWITCHED_OFF: 'Without the switch, extensions are listed; with it, none. The proposed setting works in this unsigned environment.',
  STILL_LISTED: 'Extensions stay listed although the proposed setting names them, or others are listed. The setting is not enough.',
  NOT_REPRODUCED: 'No start listed an extension. The cause of the X1 result is not shown here; the effect of the setting stays open.',
  REVIEW: 'Something did not go as planned. No conclusion before a review.',
};

function startText(s: Start): string[] {
  const x = s.said.extensions;
  const events = Object.entries(s.said.events).map(([n, c]) => `${n} ${c}`).join(', ');
  const m = s.made;
  return [
    `## ${s.setup}: ${SETUP_TEXT[s.setup]}`,
    '',
    `- Reached: ${s.reached}; stopped early: ${s.stop ?? 'no'}${s.refusal === null ? '' : ` (${s.refusal})`}; end: ${s.ended ?? 'not started'}`,
    `- Account named: ${s.said.account ?? 'no answer'}; version named: ${s.said.version ?? 'no'}`,
    x === null ? '- Extensions: no answer' : `- Extensions listed: ${x.entries}; built in and known: ${x.builtIn.length}${x.builtIn.length > 0 ? ` (${x.builtIn.join(', ')})` : ''}; known name from elsewhere: ${x.knownNameElsewhere.length}; built in and unknown: ${x.builtInUnknown}; other: ${x.elsewhere}; load errors: ${x.errors ?? 'unclear'}`,
    `- Other documented messages: ${events === '' ? 'none' : events}; text on the error output: ${s.errorTextBytes} bytes (not kept)`,
    `- Tries to connect, all refused: Anthropic ${s.tries.anthropic}, downloads ${s.tries.downloads}, other ${s.tries.other}, unreadable ${s.tries.unreadable}`,
    `- Other processes when it ended: ${s.otherProcesses ?? 'not reported'}; every process ended: ${s.settled ? 'yes' : 'NOT PROVEN'}`,
    m === null || typeof m === 'string' ? `- Files made: ${m ?? 'not looked at'}` : `- Files and folders made: own folder ${m.home}, user folders ${m.user}, temporary ${m.temp}, working folder ${m.work}; known names: ${m.names.length > 0 ? m.names.join(', ') : 'none'}; other names: ${m.otherNames}`,
    `- Test folder: ${s.folder ?? 'not made'}; places outside changed: ${s.outsideChanged.length > 0 ? s.outsideChanged.join(', ') : 'none'}`,
    '',
  ];
}

export function reportText(r: CheckResult, head: { fingerprint: string; at: string; simulated: boolean }): string {
  return [
    `# Extension check: ${r.verdict}`,
    '',
    VERDICTS[r.verdict],
    '',
    `- ${head.simulated ? 'SIMULATED PROGRAM. This says nothing about Claude Code' : 'Claude Code 2.1.358, not signed in, no network, no question'}`,
    `- Code ${head.fingerprint}, ${head.at}`,
    `- Ordinary questions: ${r.ordinary === null ? 'no answer' : `${r.ordinary} extensions listed`}`,
    `- To look at: ${r.findings.length > 0 ? r.findings.join('; ') : 'nothing'}`,
    '',
    ...r.starts.flatMap(startText),
  ].join('\n');
}
