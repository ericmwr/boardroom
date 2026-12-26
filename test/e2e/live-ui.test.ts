/**
 * Browser tests of the live Claude mode (Assignment 011A).
 *
 * The real server, coordinator, gate and adapter with the simulated Windows
 * parts and the simulated Claude Code of test/live/support.ts. No provider is
 * started or contacted; the "live" replies below are synthetic.
 *
 * Prerequisite: npm run boardroom:install (builds web/dist).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { LIVE_AUTHORIZATION } from '../../src/live/policy.ts';
import { type LiveWorld, liveWorld, service, SKIP } from '../live/support.ts';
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

async function open(app: App, viewport = { width: 1440, height: 900 }): Promise<any> {
  const ctx = await browser.newContext({ viewport, baseURL: app.origin, deviceScaleFactor: SHOTS === null ? 1 : 2 });
  const page = await ctx.newPage();
  await page.goto('/launch/test-launch-token-0123456789');
  await page.waitForSelector('.ws-head');
  return page;
}
async function shot(page: any, name: string): Promise<void> {
  if (SHOTS !== null) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function withApp(w: LiveWorld, opts: Parameters<typeof service>[2], body: (app: App, page: any) => Promise<void>): Promise<void> {
  const app = await startApp({ staticDir: DIST, live: (db) => service(w, db, opts) });
  try {
    const page = await open(app);
    await page.getByRole('button', { name: 'Create channel' }).click();
    await page.getByPlaceholder('New channel name').fill('General');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'General', exact: true }).waitFor();
    await body(app, page);
    await page.context().close();
  } finally {
    await app.close();
  }
}
const liveRadio = (page: any) => page.getByRole('radio', { name: 'Live', exact: true });
async function checkReady(page: any): Promise<void> {
  await page.getByRole('button', { name: 'Check readiness' }).click();
  await page.getByText('Ready for one question').waitFor();
}
async function confirm(page: any, question: string): Promise<void> {
  await page.getByLabel('Your question or message').fill(question);
  await page.keyboard.press('Control+Enter');
  await page.getByRole('dialog', { name: 'Send this to Claude?' }).waitFor();
  await page.getByRole('checkbox', { name: /approve sending/ }).check();
  await page.getByRole('button', { name: 'Send to Claude' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
}

test('E2E-L1 with the repository\'s own authorizations Live cannot be chosen; the checks say why; simulated mode still works', { skip }, async () => {
  const w = await liveWorld('e2e-off');
  await withApp(w, { hooks: { authorization: LIVE_AUTHORIZATION, approvedIdentities: [] } }, async (_app, page) => {
    assert.equal(await liveRadio(page).isDisabled(), true);
    await page.getByRole('button', { name: 'Check readiness' }).click();
    await page.getByText(/Last check/).waitFor();
    assert.equal(await liveRadio(page).isDisabled(), true);
    await page.locator('.live-checks summary').click();
    const panel = await page.locator('.live-section').innerText();
    assert.match(panel, /No live call is authorized/);
    assert.match(panel, /The Windows test of this version has not been accepted yet/);
    assert.match(await page.locator('.ws-head').innerText(), /Simulated/);
    await page.locator('.live-section').scrollIntoViewIfNeeded();
    await shot(page, 'live-1-off');
    await page.getByRole('radio', { name: 'Ask', exact: true }).click();
    await page.getByLabel('Your question or message').fill('A simulated question');
    await page.keyboard.press('Control+Enter');
    await page.getByRole('button', { name: 'Start Ask' }).click();
    await page.locator('.sim-tag').first().waitFor();
    assert.equal(w.launches().length, 0);
  });
});

test('E2E-L2 a live question: exact text, approval required, running, answer, refresh', { skip }, async () => {
  const w = await liveWorld('e2e-ok');
  w.plan.scenario = 'slow-success';
  w.plan.delayMs = 700;
  w.plan.reply = 'SYNTHETIC ANSWER from the simulated Claude Code:\n\n1. Rent a sprayer for two jobs first.\n2. Hire when the booking backlog stays above eight weeks.';
  await withApp(w, {}, async (_app, page) => {
    await checkReady(page);
    await liveRadio(page).click();
    assert.equal(await page.getByRole('radio', { name: 'Council', exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole('radio', { name: 'Codex', exact: true }).isDisabled(), true);
    assert.equal(await page.getByRole('radio', { name: 'Grok', exact: true }).isDisabled(), true);
    await page.getByLabel('Your question or message').fill('Should we hire a painter or buy a sprayer?');
    await page.keyboard.press('Control+Enter');
    const dlg = page.getByRole('dialog', { name: 'Send this to Claude?' });
    await dlg.waitFor();
    const text = await dlg.innerText();
    assert.match(text, /This text will leave this computer/);
    assert.match(text, /Anthropic/);
    assert.match(await page.getByLabel('Exact text to send').innerText(), /Should we hire a painter or buy a sprayer\?/);
    const send = page.getByRole('button', { name: 'Send to Claude' });
    assert.equal(await send.isDisabled(), true, 'not without the approval');
    await page.keyboard.press('Control+Enter');
    assert.equal(await dlg.count(), 1, 'the keyboard cannot skip the approval');
    await shot(page, 'live-2-confirm');
    await page.getByRole('checkbox', { name: /approve sending/ }).check();
    await send.click();
    await page.getByText(/waiting for Claude/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Stop the discussion' }).first().isEnabled(), true);
    await shot(page, 'live-3-running');
    await page.locator('.msg-agent .live-tag').waitFor();
    await page.getByText('Discussion complete').waitFor();
    assert.equal(await page.locator('.sim-tag').count(), 0);
    await shot(page, 'live-4-answer');
    assert.equal(await liveRadio(page).getAttribute('aria-checked'), 'true');
    await page.getByText('Check readiness before sending a live question.').first().waitFor();
    await page.reload();
    await page.locator('.msg-agent .live-tag').waitFor();
    assert.equal(await page.getByRole('radio', { name: 'Simulated', exact: true }).getAttribute('aria-checked'), 'true', 'a refresh returns to simulated mode');
    assert.equal(w.launches().length, 1);
  });
});

test('E2E-L3 stopped, usage limit, sign-in, timeout and refusal are named plainly', { skip }, async () => {
  for (const [scenario, title] of [['quota', 'Usage limit reached.'], ['login', 'Claude sign-in needed.'], ['refusal', 'Claude declined to answer.'], ['malformed', 'No usable answer.'], ['hang', 'Timed out.'], ['stop', 'Stopped.']] as const) {
    const w = await liveWorld(`e2e-${scenario}`);
    w.plan.scenario = scenario === 'stop' ? 'hang' : scenario;
    await withApp(w, scenario === 'hang' ? { policy: { providerTimeoutMs: 500 } } : {}, async (_app, page) => {
      await checkReady(page);
      await liveRadio(page).click();
      await confirm(page, 'A question');
      if (scenario === 'stop') await page.getByRole('button', { name: 'Stop the discussion' }).first().click();
      await page.locator('.run-end-bad').getByText(title).waitFor();
      assert.equal(await page.locator('.msg-agent').count(), 0);
      if (scenario === 'quota') await shot(page, 'live-5-limit');
    });
  }
});

test('E2E-L4 narrow window: the switch, the confirmation and Stop stay reachable', { skip }, async () => {
  const w = await liveWorld('e2e-narrow');
  w.plan.scenario = 'hang';
  await withApp(w, {}, async (_app, page) => {
    await checkReady(page);
    await page.setViewportSize({ width: 420, height: 860 });
    await liveRadio(page).click();
    await confirm(page, 'A question on a narrow window');
    await page.getByText(/waiting for Claude/).waitFor();
    assert.equal(await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), true);
    await shot(page, 'live-6-narrow');
    await page.getByRole('button', { name: 'Stop the discussion' }).first().click();
    await page.locator('.run-end-bad').getByText('Stopped.').waitFor();
  });
});

test('E2E-L5 a hostile live reply is shown as text and nothing in it runs; a cut-off one is not shown', { skip }, async () => {
  const w = await liveWorld('e2e-hostile');
  w.plan.reply = '<script>window.pwned = 1</script><img src=x onerror="window.pwned = 2"> [click](javascript:window.pwned=3) <a href="https://example.invalid">a</a>';
  await withApp(w, {}, async (_app, page) => {
    await checkReady(page);
    await liveRadio(page).click();
    await confirm(page, 'A question');
    await page.getByText('Discussion complete').waitFor();
    const reply = page.locator('.msg-agent').first();
    assert.match(await reply.innerText(), /<script>window\.pwned = 1<\/script><img src=x/);
    assert.equal(await reply.locator('script, img, a, iframe').count(), 0);
    assert.equal(await page.evaluate('window.pwned === undefined'), true);
  });
  const cut = await liveWorld('e2e-cut');
  cut.plan.scenario = 'custom';
  cut.plan.over = { stop_reason: 'max_tokens' };
  await withApp(cut, {}, async (_app, page) => {
    await checkReady(page);
    await liveRadio(page).click();
    await confirm(page, 'A question');
    await page.locator('.run-end-bad').getByText('No usable answer.').waitFor();
    assert.equal(await page.locator('.msg-agent').count(), 0);
    assert.ok(!(await page.locator('body').innerText()).includes('SYNTHETIC ANSWER'));
  });
});
