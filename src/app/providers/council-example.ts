/**
 * The demonstration Council of Assignment 014A.
 *
 * The company in the question is fictional (ADR-003, Review 060). Everything
 * below it is an invented example text: no provider wrote it, and each reply
 * says so in its first line. It shows what a useful
 * Council looks like: independent positions that differ, a critique of named
 * claims, a rebuttal that concedes and defends, and a synthesis that keeps the
 * disagreement visible.
 */
export const COUNCIL_EXAMPLE = {
  channel: 'council-example',
  question: 'Should Quillbrook Painting prioritize hiring another experienced painter, investing in production equipment, or completing its internal estimating application before expanding?',
} as const;

const NOTE = '*Simulated example. No provider wrote this answer, and the company is fictional.*';

const TURNS: Readonly<Record<string, string>> = {
  'codex:independent': `**Recommendation:** finish the internal estimating application first, in a deliberately small version, and only then add people or equipment.

**Reasoning.** Expansion multiplies whatever the company already does. If estimates are uneven, another painter or a new machine makes the losses larger and harder to see. An application that compares estimated with actual hours and materials per job also tells you which of the other two options pays back.

**Assumptions**
- The application is far enough along to be useful within about one season.
- The owner has the time to finish it without neglecting current jobs.

**Risks and uncertainty.** Software projects run late, and an internal tool earns nothing until every estimate goes through it. I have no figures for backlog, margins or remaining work.

**What would change my position:** a steady backlog of refused work, or a realistic completion date more than six months away.`,

  'claude:independent': `**Recommendation:** hire the experienced painter first, provided that demand is proven.

**Reasoning.** A company that turns work away is limited by skilled hours. An experienced painter adds capacity in the first week, can lead a second crew and lowers the dependence on the owner. Equipment and software raise the output of people who are already there; neither one covers a second job on the same day.

**Assumptions**
- There is refused or delayed work for most of the year, not only in the peak season.
- Cash flow carries a full wage through a slow month.

**Risks and uncertainty.** A wage is a lasting commitment, and a poor hire costs reputation. I do not know the seasonal pattern.

**What would change my position:** a backlog that exists only in summer, or no one available with the right experience.`,

  'grok:independent': `**Recommendation:** buy production equipment first, but only what current jobs would use every week.

**Reasoning.** Equipment is the one option you can test cheaply: rent it for two jobs, measure the hours, then buy or walk away. It has resale value. A wage and a half-finished software project have none.

**Assumptions**
- A large share of the work suits spraying or other mechanised steps.
- The present crew can learn the equipment without losing quality.

**Risks and uncertainty.** Masking and preparation can eat the time saved. The gain differs strongly between interiors and exteriors.

**What would change my position:** a job mix that is mostly detailed interior work, or a rental test that saves less than about 10 percent of the hours.`,

  'grok:critique': `**On turn 1 (Codex).** "Expansion multiplies whatever the company already does" is a fair principle, but the answer uses it to justify an open-ended software project. It gives no completion criterion. The strongest part should survive: without hours per job, nobody can tell which option pays back.

**On turn 2 (Claude).** "Adds capacity in the first week" is not supported. Finding an experienced painter takes time, and a new lead still learns the company's standards. The answer also makes everything depend on proven demand and does not say how to prove it. Its strong point: only people can cover two sites on the same day.

**On turn 3, my own answer.** I called equipment the cheapest test but gave no evidence for the 10 percent threshold; it is a guess. I also overlooked that a rental test needs the same hours-per-job records that Codex asks for.

**Real disagreement or wording?** All three want a measurement before a large commitment; that difference is only wording. The real disagreement is what limits the company now: information (Codex), skilled hours (Claude) or output per hour (me).

**Missing from all three:** the owner's own time. Hiring, testing equipment and finishing software all compete for it.`,

  'claude:rebuttal': `**I concede two points.**
- "Adds capacity in the first week" was too strong. Counting the search and the settling in, two to three months is a more honest assumption.
- I made proven demand a condition without saying how to prove it. A simple log of refused and delayed jobs, with size and month, would do.

**I still defend one point.** If that log shows refused work through most of the year, hiring should come first. Better records and better equipment do not put a second crew on a second site.

**My revised position.** Keep the log for six to eight weeks. Hire if the refused work is spread over the year. If it is concentrated in the peak season, use seasonal help and do not take on a permanent wage.

**Still unresolved.** Codex and I disagree about whether the software has to be finished first. I think a spreadsheet is enough for this decision. The critique is right that the owner's time may be the real limit, and I cannot settle that from here.`,

  'codex:summary': `*Simulated example. No provider wrote this synthesis.*

## 1. Executive recommendation
Do not commit to any of the three yet. Spend six to eight weeks recording refused jobs and hours per job, using only the part of the estimating application that this needs. Then hire if the refused work is spread over the year, or choose equipment if it is seasonal and the jobs suit it.

## 2. Areas of agreement
- A measurement should come before a large commitment.
- Hours per job are needed to compare the options.
- The owner's time is limited and all three options compete for it.

This agreement is not proof. All three participants worked without the company's figures.

## 3. Material disagreements
- **What limits the company now.** Codex says information, Claude says skilled hours, Grok says output per hour.
- **Whether the software must be finished first.** Codex holds that it should lead. Claude holds that a spreadsheet is enough. This was not settled.

## 4. Strongest arguments on each side
- **Hiring:** only people can cover two sites on the same day.
- **Equipment:** it can be rented and measured before any purchase, and it keeps a resale value.
- **Estimating application:** without records, nobody can tell which of the other two options pays back.

## 5. Risks and assumptions
- Demand is assumed, not shown.
- The time needed to finish the software is unknown.
- The savings from equipment are a guess until they are measured.
- A permanent wage is hard to reverse.

## 6. Outstanding questions
- How many jobs were refused or delayed in each month of the last year?
- How much work is left until the application is used for every estimate?
- Which share of the jobs suits production equipment?

## 7. Recommended next actions
1. Start a log of refused and delayed jobs this week.
2. Record hours per job, in the estimating application if that part works, otherwise in a spreadsheet.
3. Rent equipment for two suitable jobs and compare the hours.
4. Decide after eight weeks, with these figures.

Unresolved disagreement: yes`,
};

/** The example reply for this speaker and role, or undefined for any other question. */
export function councilExampleReply(speaker: string, role: string, question: string): string | undefined {
  if (question.trim() !== COUNCIL_EXAMPLE.question) return undefined;
  const text = TURNS[`${speaker}:${role}`];
  return text === undefined || role === 'summary' ? text : `${NOTE}\n\n${text}`;
}
