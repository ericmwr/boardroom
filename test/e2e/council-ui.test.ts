/**
 * Browser tests of the live Council (Assignment 014A).
 *
 * The real server, coordinator, gate and adapters with the simulated Windows
 * parts and the simulated programs of test/live/support.ts, and synthetic
 * decisions of Eric. No provider is started or contacted. The replies are the
 * labelled example texts of src/app/providers/council-example.ts.
 *
 * Prerequisite: npm run boardroom:install (builds web/dist).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { COUNCIL_EXAMPLE, councilExampleReply } from '../../src/app/providers/council-example.ts';
import { store } from '../../src/app/store.ts';
import { ALLOWED, EXACT, type Faults, DECIDED, UNDECIDED } from '../live/council-support.ts';
import { AUTHORIZED, type LiveWorld, liveWorld, service, SKIP } from '../live/support.ts';
import { type App, REPO, startApp } from '../web/helpers.ts';

const DIST = path.join(REPO, 'web', 'dist');
const SHOTS = process.env.BOARDROOM_E2E_SHOTS ?? null;
let pw: { chromium: { launch(): Promise<any> } } | null = null;
try {
  pw = createRequire(import.meta.url)('playwright');
} catch {
  pw = null;
}
const skip = SKIP !== false ? SKIP : pw === null ? 'Playwright is not available on this machine (cloud-only browser suite)' : !fs.existsSync(path.join(DIST, 'index.html')) ? 'web/dist is not built: run npm run boardroom:install' : false;

let browser: any;
before(async () => {
  if (skip === false) browser = await pw!.chromium.launch();
});
after(async () => {
  await browser?.close();
});
async function shot(page: any, name: string): Promise<void> {
  if (SHOTS !== null) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

interface Stage { app: App; page: any; w: LiveWorld; faults: Faults; delay: Record<number, number> }

async function stage(name: string, opts: Parameters<typeof service>[2], body: (s: Stage) => Promise<void>, viewport = { width: 1440, height: 960 }): Promise<void> {
  const w = await liveWorld(`e2e-lc-${name}`, { codex: 'home', grok: 'parts' });
  const app = await startApp({ staticDir: DIST, live: (db) => service(w, db, opts) });
  const faults: Faults = {};
  const delay: Record<number, number> = {};
  app.coord.onEvent((e) => {
    if (e.type !== 'attempt_dispatched') return;
    const turn = e.data.turn as number;
    const speaker = e.data.speaker as string;
    const role = store.run(app.db, e.runId!)!.mode === 'council' ? (['independent', 'independent', 'independent', 'critique', 'rebuttal', 'summary'][turn - 1]!) : 'ask';
    Object.assign(w.plan, { provider: speaker, scenario: faults[turn] ?? (delay[turn] === undefined ? 'success' : 'slow-success'), delayMs: delay[turn] ?? 0, reply: councilExampleReply(speaker, role, COUNCIL_EXAMPLE.question) ?? 'SYNTHETIC ANSWER' });
  });
  try {
    const ctx = await browser.newContext({ viewport, baseURL: app.origin, deviceScaleFactor: SHOTS === null ? 1 : 2, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    await page.goto('/launch/test-launch-token-0123456789');
    await page.waitForSelector('.ws-head');
    if (viewport.width < 900) await page.evaluate("fetch('/api/session').then((r) => r.json()).then((s) => fetch('/api/commands', { method: 'POST', headers: { 'content-type': 'application/json', 'x-boardroom-csrf': s.csrf }, body: JSON.stringify({ kind: 'create-channel', actor: 'human', name: 'Growth plans' }) }))");
    else {
      await page.getByRole('button', { name: 'Create channel' }).click();
      await page.getByPlaceholder('New channel name').fill('Growth plans');
      await page.keyboard.press('Enter');
    }
    await page.getByRole('heading', { name: /Growth plans/ }).waitFor();
    await body({ app, page, w, faults, delay });
    await ctx.close();
  } finally {
    await app.close();
  }
}

const card = (page: any, turn: number) => page.getByRole('region', { name: `Your approval for turn ${turn}` });
async function approve(page: any, turn: number): Promise<void> {
  await card(page, turn).waitFor();
  await card(page, turn).getByRole('checkbox').check();
  await card(page, turn).getByRole('button', { name: new RegExp(`Send turn ${turn}`) }).click();
}
async function checkAll(page: any): Promise<void> {
  await page.getByRole('button', { name: 'Check all three' }).first().click();
  await page.getByText('Ready for one Council').waitFor();
}
async function review(page: any, approval: 'Automatic' | 'Manual' = 'Manual'): Promise<any> {
  await page.getByRole('radio', { name: 'Live', exact: true }).click();
  await page.getByRole('radio', { name: 'Council', exact: true }).click();
  if (approval === 'Manual') await page.getByRole('radio', { name: 'Manual', exact: true }).click();
  else assert.equal(await page.getByRole('radio', { name: 'Automatic', exact: true }).getAttribute('aria-checked'), 'true', 'Automatic is chosen from the start');
  await page.getByLabel('Your question or message').fill(COUNCIL_EXAMPLE.question);
  await page.keyboard.press('Control+Enter');
  const dlg = page.getByRole('dialog', { name: approval === 'Manual' ? 'Start a live Council?' : 'Start an automatic Council?' });
  await dlg.waitFor();
  return dlg;
}
async function begin(page: any): Promise<void> {
  const dlg = await review(page);
  await dlg.getByRole('checkbox').check();
  await dlg.getByRole('button', { name: 'Start live Council' }).click();
  await dlg.waitFor({ state: 'detached' });
}
async function beginAutomatic(page: any): Promise<void> {
  const dlg = await review(page, 'Automatic');
  await dlg.getByRole('checkbox').check();
  await dlg.getByRole('button', { name: 'Start Council', exact: true }).click();
  await dlg.waitFor({ state: 'detached' });
}
const progress = (page: any) => page.getByRole('region', { name: 'Council progress' });
const inView = (locator: any): Promise<boolean> => locator.evaluate((e: any) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= e.ownerDocument.defaultView.innerHeight && r.height > 0; });
const noSidewaysScroll = async (page: any): Promise<void> => assert.equal(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);

test('E2E-C1 without Eric\'s decisions the live Council is switched off and says exactly what is missing; as delivered it needs only the checks', { skip }, async () => {
  await stage('off', { hooks: { ...ALLOWED, councilAuthorization: UNDECIDED } }, async ({ page, w }) => {
    await page.getByRole('button', { name: 'Check all three' }).click();
    await page.getByRole('radio', { name: 'Live', exact: true, disabled: false }).waitFor();
    const panel = page.locator('.council-section');
    assert.match(await panel.innerText(), /Switched off/);
    assert.match(await panel.innerText(), /0 of 6 decisions recorded/);
    await panel.locator('summary').click();
    assert.equal(await panel.locator('.lc-missing').count(), 6);
    await page.getByRole('radio', { name: 'Live', exact: true }).click();
    const council = page.getByRole('radio', { name: 'Council', exact: true });
    assert.equal(await council.isDisabled(), true);
    assert.match(await page.locator('.composer-foot').innerText(), /Live Council is switched off/);
    await shot(page, '014A-1-readiness-switched-off');
    assert.equal(w.launches().length, 0);
    await page.getByRole('radio', { name: 'Simulated', exact: true }).click();
    assert.equal(await council.isDisabled(), false, 'the simulated Council stays available');
  });
  await stage('manual-only', { hooks: { ...ALLOWED, councilAuthorization: { ...DECIDED, automatic: null } } }, async ({ page, w }) => {
    const panel = page.locator('.council-section');
    assert.match(await panel.innerText(), /Not ready/);
    assert.match(await panel.innerText(), /6 of 6 decisions recorded/);
    await checkAll(page);
    await page.getByRole('radio', { name: 'Live', exact: true }).click();
    assert.equal(await page.getByRole('radio', { name: 'Council', exact: true }).isDisabled(), false);
    // 015A: without Eric's decision on it, Automatic can be seen but not chosen, and Manual is what starts.
    assert.equal(await page.getByRole('radio', { name: 'Automatic', exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole('radio', { name: 'Manual', exact: true }).getAttribute('aria-checked'), 'true');
    assert.match(await page.locator('.composer-foot').innerText(), /Automatic is switched off: your decision on it is not recorded yet/);
    await page.getByLabel('Your question or message').fill(COUNCIL_EXAMPLE.question);
    await shot(page, '015A-9-automatic-undecided');
    await page.keyboard.press('Control+Enter');
    await page.getByRole('dialog', { name: 'Start a live Council?' }).waitFor();
    assert.equal(w.launches().length, 0);
  });
  // 015A.1: the repository's own decisions. Automatic is the choice that is already made, and it still only opens the confirmation.
  const { councilAuthorization: _, ...delivered } = ALLOWED;
  await stage('delivered', { hooks: delivered }, async ({ page, w }) => {
    assert.match(await page.locator('.council-section').innerText(), /6 of 6 decisions recorded/);
    await checkAll(page);
    await page.getByRole('radio', { name: 'Live', exact: true }).click();
    assert.equal(await page.getByRole('radio', { name: 'Automatic', exact: true }).getAttribute('aria-checked'), 'true');
    assert.equal(await page.getByRole('radio', { name: 'Manual', exact: true }).isDisabled(), false);
    await page.getByLabel('Your question or message').fill(COUNCIL_EXAMPLE.question);
    await page.keyboard.press('Control+Enter');
    const dialog = page.getByRole('dialog', { name: 'Start an automatic Council?' });
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Start Council' }).isDisabled(), true, 'the box is not ticked yet');
    await shot(page, '015A.1-1-as-delivered-automatic');
    assert.equal(w.launches().length, 0);
  });
});

test('E2E-C2 a complete Council: consent, budget, six approvals with the shared answers, progress, synthesis, copy, refresh', { skip }, async () => {
  await stage('full', { hooks: EXACT }, async ({ page, w, delay }) => {
    await checkAll(page);
    await page.locator('.council-section').scrollIntoViewIfNeeded();
    await shot(page, '014A-1b-readiness-ready');
    const dlg = await review(page);
    const text = await dlg.innerText();
    for (const p of [/Starting sends nothing yet/, /OpenAI/, /Anthropic/, /xAI/, /two for each provider, six at most/, /Receives your question and the answers of turns 1, 2, 3, 4 and 5/, /may keep/]) assert.match(text, p);
    const go = dlg.getByRole('button', { name: 'Start live Council' });
    assert.equal(await go.isDisabled(), true, 'not without the consent');
    await shot(page, '014A-2-consent-and-budget');
    await dlg.getByRole('checkbox').check();
    await go.click();
    await card(page, 1).waitFor();
    assert.equal(w.launches().length, 0, 'starting sent nothing');
    assert.match(await page.locator('.ws-head').innerText(), /Waiting for you/);
    assert.match(await card(page, 1).innerText(), /receives only your question/);
    assert.equal(await card(page, 1).getByRole('button', { name: /Send turn 1/ }).isDisabled(), true);
    for (const t of [1, 2, 3]) await approve(page, t);
    await card(page, 4).waitFor();
    assert.equal(await card(page, 4).getByRole('checkbox').isChecked(), false, 'every turn starts without an approval');
    assert.equal(await card(page, 4).locator('.shared-answer').count(), 3);
    await card(page, 4).locator('.shared-answer summary').first().click();
    assert.match(await card(page, 4).locator('.shared-answer').first().innerText(), /finish the internal estimating application first/);
    assert.match(await card(page, 4).getByLabel('Exact text to send').innerText(), /ANSWER by Codex, turn 1, independent/);
    await card(page, 4).evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await shot(page, '014A-3-later-turn-shared-answers');
    delay[4] = 2500;
    await approve(page, 4);
    await page.getByText(/Grok Build is running; waiting for its answer/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Stop the discussion' }).first().isEnabled(), true);
    await page.waitForTimeout(1100);
    await shot(page, '014A-4-active-turn');
    assert.match(await progress(page).innerText(), /Turn 4 of 6[\s\S]*3 answers received · 3 turns left/);
    await approve(page, 5);
    await approve(page, 6);
    await page.getByText('Discussion complete').waitFor();
    assert.equal(w.launches().length, 6);
    const synthesis = page.locator('.msg-summary');
    assert.match(await synthesis.innerText(), /A disagreement remains, according to this synthesis/);
    assert.match(await synthesis.innerText(), /Agreement between the participants is not proof/);
    assert.match(await synthesis.innerText(), /Received your question and the answers of turns 1, 2, 3, 4 and 5/);
    await synthesis.getByRole('button', { name: 'Copy synthesis' }).click();
    assert.equal(await page.evaluate('navigator.clipboard.readText()'), councilExampleReply('codex', 'summary', COUNCIL_EXAMPLE.question));
    await synthesis.evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await shot(page, '014A-7-completed-synthesis');
    await page.reload();
    await page.locator('.msg-summary .synthesis-note').waitFor();
    assert.equal(await page.locator('.approval').count(), 0);
    assert.match(await page.locator('.council-section').innerText(), /2 of 2/);
  });
});

test('E2E-C3 cancelling a turn pauses without sending; Resume shows a new approval; a failure ends the Council and keeps the answers', { skip }, async () => {
  await stage('trouble', { hooks: { ...ALLOWED, authorization: { ...AUTHORIZED, callBudget: 2 } } }, async ({ page, w, faults }) => {
    await checkAll(page);
    await begin(page);
    await approve(page, 1);
    await card(page, 2).waitFor();
    await card(page, 2).getByRole('button', { name: 'Cancel this turn' }).click();
    await page.locator('.run-end-paused').waitFor();
    assert.match(await page.locator('.run-end-paused').innerText(), /Nothing is on its way/);
    assert.equal(await page.locator('.approval').count(), 0);
    assert.equal(w.launches().length, 1);
    await shot(page, '014A-5-paused');
    await page.getByRole('button', { name: /^Resume/ }).first().click();
    await approve(page, 2);
    await approve(page, 3);
    faults[4] = 'quota';
    await approve(page, 4);
    const end = page.locator('.run-end-bad').last();
    await end.waitFor();
    assert.match(await page.locator('.transcript').innerText(), /Turn 4 \(Grok Build, critique\) gave no usable answer: usage limit reached.* no later turn was sent/);
    assert.equal(await page.locator('.msg-agent').count(), 3);
    assert.equal(await page.locator('.msg-agent .msg-tools button').count(), 3, 'the earlier answers can be copied');
    assert.equal(await page.locator('.msg-summary').count(), 0);
    await end.scrollIntoViewIfNeeded();
    await shot(page, '014A-6-incomplete');
    assert.equal(w.launches().length, 4);
    await page.getByText('Discussion complete').waitFor({ state: 'detached' });
  });
});

test('E2E-C4 on a narrow screen the approval, Stop and the synthesis stay usable', { skip }, async () => {
  await stage('narrow', { hooks: ALLOWED }, async ({ page, w }) => {
    await page.getByRole('radio', { name: 'Council', exact: true }).waitFor();
    // The details are closed on a narrow screen; the notice above the question offers the same check.
    await page.evaluate("fetch('/api/session').then((r) => r.json()).then((s) => Promise.all(['codex', 'claude', 'grok'].map((provider) => fetch('/api/live/check', { method: 'POST', headers: { 'content-type': 'application/json', 'x-boardroom-csrf': s.csrf }, body: JSON.stringify({ provider }) }))))");
    await page.waitForFunction("fetch('/api/state').then((r) => r.json()).then((s) => s.council.available)");
    await page.reload();
    await begin(page);
    await noSidewaysScroll(page);
    for (const t of [1, 2, 3]) await approve(page, t);
    await card(page, 4).waitFor();
    await noSidewaysScroll(page);
    await card(page, 4).evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await shot(page, '014A-8-narrow-approval');
    for (const t of [4, 5, 6]) await approve(page, t);
    await page.locator('.msg-summary .synthesis-note').waitFor();
    await noSidewaysScroll(page);
    await page.locator('.msg-summary').evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await shot(page, '014A-8b-narrow-synthesis');
    assert.equal(w.launches().length, 6);
  }, { width: 420, height: 880 });
});

test('E2E-C5 automatic: one clear approval, then all six turns run; progress and Stop stay in view and earlier answers can be read meanwhile', { skip }, async () => {
  await stage('auto', { hooks: EXACT }, async ({ page, w, delay }) => {
    await checkAll(page);
    const dlg = await review(page, 'Automatic');
    await shot(page, '015A-1-automatic-approval-top');
    const text = await dlg.innerText();
    for (const p of [/One approval sends all six turns/, /before you have read them/, /Selected history: none/, /requested model: \S+/, /OpenAI/, /Anthropic/, /xAI/, /Receives your question and the answers of turns 1, 2 and 3/, /turn 4 receives the answers of Codex/, /At most 6 launches and 42 minutes/, /Stop ends the Council at once/, /This covers no other discussion/]) assert.match(text, p);
    assert.ok(text.includes(COUNCIL_EXAMPLE.question));
    assert.equal(await dlg.locator('.launches tbody tr').count(), 3);
    const go = dlg.getByRole('button', { name: 'Start Council', exact: true });
    assert.equal(await go.isDisabled(), true, 'not without the checkbox');
    await page.keyboard.press('Control+Enter');
    assert.equal(await dlg.count(), 1, 'the keyboard does not skip the checkbox');
    await dlg.getByRole('checkbox').check();
    await go.scrollIntoViewIfNeeded();
    await shot(page, '015A-2-automatic-approval-checkbox');
    assert.equal(w.launches().length, 0);
    Object.assign(delay, { 1: 300, 2: 1200, 3: 300, 4: 3500, 5: 1500 });
    await go.click();
    await progress(page).getByText('Turn 4 of 6').waitFor();
    await page.locator('[aria-current=\"step\"]').getByText(/Grok Build is running; waiting for its answer/).waitFor();
    assert.equal(await page.locator('.approval').count(), 0, 'no turn asks for anything');
    assert.match(await progress(page).innerText(), /Turn 4 of 6[\s\S]*Grok · Critique[\s\S]*3 answers received · 3 turns left · \d+:\d\d elapsed/);
    const stop = progress(page).getByRole('button', { name: 'Stop Council' });
    assert.equal(await inView(stop), true);
    await page.locator('.transcript').evaluate((e: any) => e.scrollTo({ top: e.scrollHeight }));
    await shot(page, '015A-3-automatic-running');
    // Eric goes back to the first answer; the next turns do not move the page.
    await page.locator('.msg-agent').first().evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(100);
    const top = await page.locator('.transcript').evaluate((e: any) => e.scrollTop);
    await progress(page).getByText('Turn 5 of 6').waitFor();
    await page.getByRole('button', { name: 'New activity' }).waitFor();
    assert.equal(await page.locator('.transcript').evaluate((e: any) => e.scrollTop), top);
    assert.equal(await inView(stop), true, 'Stop stays in view while an earlier answer is read');
    await shot(page, '015A-4-reading-while-running');
    await page.getByText('Discussion complete').waitFor();
    assert.equal(w.launches().length, 6);
    assert.equal(await progress(page).count(), 0);
    assert.match(await page.locator('.run-end-ok').innerText(), /6 of 6 attempts used · \d+:\d\d from start to end/);
    assert.match(await page.locator('.run-kicker').innerText(), /one approval at the start/i);
    await page.locator('.msg-summary').evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await shot(page, '015A-5-automatic-complete');
  });
});

test('E2E-C6 automatic: Pause, reload and Resume keep the approval; Stop ends the turn that is on its way; a changed choice starts the manual one', { skip }, async () => {
  await stage('auto-control', { hooks: ALLOWED }, async ({ page, w, delay }) => {
    await checkAll(page);
    delay[2] = 1500;
    await beginAutomatic(page);
    await progress(page).getByText('Turn 2 of 6').waitFor();
    await page.locator('[aria-current=\"step\"]').getByText(/Claude Code is running; waiting for its answer/).waitFor();
    await progress(page).getByRole('button', { name: 'Pause' }).click();
    await page.locator('.run-end-paused').getByText(/Paused before turn 3/).waitFor();
    assert.match(await page.locator('.run-end-paused').innerText(), /continues with the remaining turns under your approval, which is valid until/);
    assert.equal(w.launches().length, 2);
    await shot(page, '015A-6-automatic-paused');
    await page.reload();
    await progress(page).getByText('paused').waitFor();
    assert.equal(w.launches().length, 2, 'reading and reloading start nothing');
    delay[3] = 5000;
    await progress(page).getByRole('button', { name: 'Resume' }).click();
    await page.locator('[aria-current=\"step\"]').getByText(/Grok Build is running; waiting for its answer/).waitFor();
    await progress(page).getByRole('button', { name: 'Stop Council' }).click();
    await page.locator('.run-end-bad').getByText('Stopped.').waitFor();
    assert.equal(w.launches().length, 3);
    assert.equal(await page.locator('.msg-agent:not(.msg-thinking)').count(), 2, 'the earlier answers stay');
    await page.locator('.composer-note').getByText(/still confirming/).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Check all three' }).first().click();
    await page.getByText('Ready for one Council').waitFor();
    const dlg = await review(page, 'Manual');
    await shot(page, '015A-7-manual-start');
    await dlg.getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Start live Council' }).click();
    await card(page, 1).waitFor();
    await card(page, 1).evaluate((e: any) => e.scrollIntoView({ block: 'start' }));
    await shot(page, '015A-8-manual-turn-approval');
    assert.equal(w.launches().length, 3, 'manual sends nothing before the approval of the turn');
  });
});

test('E2E-C7 on a narrow screen the automatic approval, the progress and Stop stay usable', { skip }, async () => {
  await stage('auto-narrow', { hooks: ALLOWED }, async ({ page, w, delay }) => {
    await page.evaluate("fetch('/api/session').then((r) => r.json()).then((s) => Promise.all(['codex', 'claude', 'grok'].map((provider) => fetch('/api/live/check', { method: 'POST', headers: { 'content-type': 'application/json', 'x-boardroom-csrf': s.csrf }, body: JSON.stringify({ provider }) }))))");
    await page.waitForFunction("fetch('/api/state').then((r) => r.json()).then((s) => s.council.available)");
    await page.reload();
    delay[2] = 1500;
    await beginAutomatic(page);
    await noSidewaysScroll(page);
    await progress(page).getByText('Turn 2 of 6').waitFor();
    await page.locator('[aria-current=\"step\"]').getByText(/Claude Code is running; waiting for its answer/).waitFor();
    assert.equal(await inView(progress(page).getByRole('button', { name: 'Stop Council' })), true);
    await noSidewaysScroll(page);
    await shot(page, '015A-10-narrow-running');
    await page.getByText('Discussion complete').waitFor();
    assert.equal(w.launches().length, 6);
  }, { width: 420, height: 880 });
});
