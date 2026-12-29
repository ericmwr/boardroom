/**
 * Browser tests of live mode (Assignment 011A; Codex since 012A, Grok since 013A).
 *
 * The real server, coordinator, gate and adapter with the simulated Windows
 * parts and the simulated Claude Code, Codex and Grok Build of test/live/support.ts. No provider is
 * started or contacted; the "live" replies below are synthetic.
 *
 * Prerequisite: npm run boardroom:install (builds web/dist).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { CODEX_AUTHORIZED, CODEX_MODEL, GROK_AUTHORIZED, GROK_MODEL, type LiveWorld, liveWorld, NOTHING_AUTHORIZED, service, SKIP } from '../live/support.ts';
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
/** Since 014C a live Council can be chosen, so Live keeps the chosen mode. A single question needs Ask. */
async function liveAsk(page: any): Promise<void> {
  await liveRadio(page).click();
  await page.getByRole('radio', { name: 'Ask', exact: true }).click();
}
async function checkReady(page: any): Promise<void> {
  await page.getByRole('button', { name: 'Check readiness' }).click();
  await page.getByText('Ready for one question').waitFor();
}
async function confirm(page: any, question: string, name = 'Claude'): Promise<void> {
  await page.getByLabel('Your question or message').fill(question);
  await page.keyboard.press('Control+Enter');
  await page.getByRole('dialog', { name: `Send this to ${name}?` }).waitFor();
  await page.getByRole('checkbox', { name: /approve sending/ }).check();
  await page.getByRole('button', { name: `Send to ${name}` }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
}

test('E2E-L1 with nothing authorized Live cannot be chosen; the checks say why; simulated mode still works', { skip }, async () => {
  const w = await liveWorld('e2e-off');
  await withApp(w, { hooks: { authorization: NOTHING_AUTHORIZED, approvedIdentities: [] } }, async (_app, page) => {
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
    await liveAsk(page);
    assert.equal(await page.getByRole('radio', { name: 'Council', exact: true }).isDisabled(), false, 'enabled since 014C');
    for (const p of ['Codex', 'Grok']) assert.equal(await page.getByRole('radio', { name: p, exact: true }).isDisabled(), false, `${p} can be looked at (012A, 013A)`);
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
    await page.getByText(/Claude Code is running; waiting for its answer/).waitFor();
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
      await liveAsk(page);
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
    await liveAsk(page);
    await confirm(page, 'A question on a narrow window');
    await page.getByText(/Claude Code is running; waiting for its answer/).waitFor();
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
    await liveAsk(page);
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
    await liveAsk(page);
    await confirm(page, 'A question');
    await page.locator('.run-end-bad').getByText('No usable answer.').waitFor();
    assert.equal(await page.locator('.msg-agent').count(), 0);
    assert.ok(!(await page.locator('body').innerText()).includes('SYNTHETIC ANSWER'));
  });
});

const BOTH = { hooks: { codexAuthorization: CODEX_AUTHORIZED } };
const tab = (page: any, name: string) => page.getByRole('tab', { name, exact: true });

test('E2E-L6 live Codex: its own checklist, exact text, approval, running, answer, refresh', { skip }, async () => {
  const w = await liveWorld('e2e-codex', { codex: 'home' });
  Object.assign(w.plan, { provider: 'codex', scenario: 'slow-success', delayMs: 700, reply: 'SYNTHETIC ANSWER from the simulated Codex (no provider was contacted):\n\n1. Sharpen the old mower first.\n2. Replace it when repairs cost more than half of a new one.' });
  await withApp(w, BOTH, async (_app, page) => {
    await checkReady(page);
    await liveAsk(page);
    assert.equal(await page.getByRole('radio', { name: 'Claude', exact: true }).getAttribute('aria-checked'), 'true');
    await page.getByRole('radio', { name: 'Codex', exact: true }).click();
    assert.equal(await tab(page, 'Codex').getAttribute('aria-selected'), 'true', 'the checklist follows the chosen provider');
    await page.locator('.composer').getByText('Codex: Check readiness before sending a live question.').waitFor();
    assert.equal(await page.getByRole('radio', { name: 'Council', exact: true }).isDisabled(), false, 'enabled since 014C');
    await page.getByLabel('Your question or message').fill('Should I sharpen the old mower or replace it?');
    await shot(page, '012A-1-provider-selection');
    await page.locator('.live-section').getByRole('button', { name: 'Check readiness' }).click();
    await page.getByText('Ready for one question').waitFor();
    assert.equal(w.launches().length, 0, 'choosing and checking start nothing');
    await page.locator('.live-checks summary').click();
    const panel = await page.locator('.live-section').innerText();
    assert.match(panel, /Live Codex/);
    assert.match(panel, new RegExp(`Requests ${CODEX_MODEL}, low reasoning effort`));
    assert.doesNotMatch(panel.replace(/^Claude$/m, ''), /Claude/, 'nothing in it speaks of Claude');
    await page.locator('.live-section').scrollIntoViewIfNeeded();
    await shot(page, '012A-2-codex-readiness');
    await page.getByLabel('Your question or message').focus();
    await page.keyboard.press('Control+Enter');
    const dlg = page.getByRole('dialog', { name: 'Send this to Codex?' });
    await dlg.waitFor();
    const text = await dlg.innerText();
    assert.match(text, /OpenAI under your ChatGPT plan/);
    assert.match(text, /does not report which model answered/);
    assert.doesNotMatch(text, /Anthropic|Claude/);
    assert.match(await page.getByLabel('Exact text to send').innerText(), /Should I sharpen the old mower or replace it\?/);
    assert.equal(await page.getByRole('button', { name: 'Send to Codex' }).isDisabled(), true);
    await shot(page, '012A-3-codex-confirmation');
    await page.getByRole('checkbox', { name: /approve sending it to OpenAI once/ }).check();
    await page.getByRole('button', { name: 'Send to Codex' }).click();
    await page.getByText(/Codex is running; waiting for its answer/).waitFor();
    await page.locator('.msg-codex .live-tag').waitFor();
    await page.getByText('Discussion complete').waitFor();
    assert.equal(await page.locator('.sim-tag').count(), 0);
    assert.match(await page.locator('.msg-codex .live-tag').getAttribute('title'), /real reply from Codex; model: gpt-0\.1-test \(requested; Codex does not report the model\)/);
    assert.ok(!(await page.locator('body').innerText()).includes('HIDDEN-REASONING-SENTINEL'));
    assert.match(await page.locator('.live-section').innerText(), /4 live calls left of 5\.[\s\S]*4 of 5 left\./, 'headline and checklist agree (A-052-02)');
    await shot(page, '012A-4-codex-completed');
    await tab(page, 'Claude').click();
    await page.getByText('Ready for one question').waitFor(); // the Codex attempt did not use up the Claude check
    await page.reload();
    await page.locator('.msg-codex .live-tag').waitFor();
    assert.equal(w.launches().length, 1);
  });
});

test('E2E-L7 a blocked Codex is explained and cannot be sent; Claude stays available', { skip }, async () => {
  const w = await liveWorld('e2e-codex-blocked', { codex: 'home' });
  w.x.w.env.OPENAI_API_KEY = 'SENTINEL-never-shown';
  await withApp(w, BOTH, async (_app, page) => {
    await checkReady(page);
    await liveAsk(page);
    await page.getByRole('radio', { name: 'Codex', exact: true }).click();
    await page.locator('.live-section').getByRole('button', { name: 'Check readiness' }).click();
    await page.getByText(/Environment names that could cause API billing: OPENAI_API_KEY/).first().waitFor();
    await page.getByLabel('Your question or message').fill('A question');
    await page.keyboard.press('Control+Enter');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.locator('.live-checks summary').click();
    await page.locator('.live-section').scrollIntoViewIfNeeded();
    await shot(page, '012A-5-codex-blocked');
    assert.ok(!(await page.locator('body').innerText()).includes('SENTINEL'));
    await page.getByRole('radio', { name: 'Claude', exact: true }).click();
    await confirm(page, 'A question');
    await page.locator('.msg-claude .live-tag').waitFor();
    assert.equal(w.launches().length, 1);
  });
});

test('E2E-L8 Codex failures are named plainly; a hostile Codex reply is shown as text; the narrow window works', { skip }, async () => {
  for (const [scenario, title] of [['quota', 'Usage limit reached.'], ['not-signed-in', 'Codex sign-in needed.'], ['command', 'No usable answer.'], ['hostile', '']] as const) {
    const w = await liveWorld(`e2e-cx-${scenario}`, { codex: 'home' });
    Object.assign(w.plan, { provider: 'codex', scenario: scenario === 'hostile' ? 'success' : scenario, ...(scenario === 'hostile' ? { reply: '<img src=x onerror="window.pwned = 2"> [click](javascript:window.pwned=3)' } : {}) });
    await withApp(w, BOTH, async (_app, page) => {
      await tab(page, 'Codex').click();
      await checkReady(page);
      await page.setViewportSize({ width: 420, height: 860 });
      await liveAsk(page);
      assert.equal(await page.getByRole('radio', { name: 'Codex', exact: true }).getAttribute('aria-checked'), 'true', 'Live starts with the provider that is ready');
      await confirm(page, 'A question', 'Codex');
      if (scenario === 'hostile') {
        await page.getByText('Discussion complete').waitFor();
        const reply = page.locator('.msg-codex').first();
        assert.match(await reply.innerText(), /<img src=x/);
        assert.equal(await reply.locator('img, a, script').count(), 0);
        assert.equal(await page.evaluate('window.pwned === undefined'), true);
      } else {
        await page.locator('.run-end-bad').getByText(title).waitFor();
        assert.equal(await page.locator('.msg-agent').count(), 0);
      }
      assert.equal(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
    });
  }
});

const ALL = { hooks: { codexAuthorization: CODEX_AUTHORIZED, grokAuthorization: GROK_AUTHORIZED } };
const THREE = { codex: 'home', grok: 'parts' } as const;

test('E2E-L9 live Grok: its own checklist, exact text, approval, running, answer, refresh; a Council would need two launches', { skip }, async () => {
  const w = await liveWorld('e2e-grok', THREE);
  Object.assign(w.plan, { provider: 'grok', scenario: 'slow-success', delayMs: 700, reply: 'SYNTHETIC ANSWER from the simulated Grok Build (no provider was contacted):\n\n1. Rent a sprayer for the next two jobs.\n2. Buy one when you need it more than once a month.' });
  await withApp(w, ALL, async (_app, page) => {
    await tab(page, 'Codex').click();
    await checkReady(page);
    await liveAsk(page);
    await page.getByRole('radio', { name: 'Grok', exact: true }).click();
    assert.equal(await tab(page, 'Grok').getAttribute('aria-selected'), 'true', 'the checklist follows the chosen provider');
    await page.locator('.composer').getByText('Grok: Check readiness before sending a live question.').waitFor();
    assert.equal(await page.getByRole('radio', { name: 'Council', exact: true }).isDisabled(), false, 'enabled since 014C');
    await page.getByLabel('Your question or message').fill('Should I rent a sprayer or buy one?');
    await shot(page, '013A-1-provider-selection');
    await page.locator('.live-section').getByRole('button', { name: 'Check readiness' }).click();
    await page.getByText('Ready for one question').waitFor();
    assert.equal(w.launches().length, 0, 'choosing and checking start nothing');
    await page.locator('.live-checks summary').click();
    const panel = await page.locator('.live-section').innerText();
    assert.match(panel, /Live Grok/);
    assert.match(panel, new RegExp(`${GROK_MODEL}, low reasoning effort`));
    assert.match(panel, /A Council needs two\./);
    assert.doesNotMatch(panel.replace(/^(Claude|Codex)$/gm, ''), /Claude|Codex/, 'nothing in it speaks of the others');
    await page.locator('.live-section').scrollIntoViewIfNeeded();
    await shot(page, '013A-2-grok-readiness');
    await page.getByLabel('Your question or message').focus();
    await page.keyboard.press('Control+Enter');
    const dlg = page.getByRole('dialog', { name: 'Send this to Grok?' });
    await dlg.waitFor();
    const text = await dlg.innerText();
    assert.match(text, /xAI under your SuperGrok or X subscription/);
    assert.match(text, /withheld if Grok Build names another model/);
    assert.match(text, /signs in through Cursor/);
    assert.doesNotMatch(text, /Anthropic|Claude|OpenAI|Codex/);
    assert.match(await page.getByLabel('Exact text to send').innerText(), /Should I rent a sprayer or buy one\?/);
    assert.equal(await page.getByRole('button', { name: 'Send to Grok' }).isDisabled(), true);
    await shot(page, '013A-3-grok-confirmation');
    await page.getByRole('checkbox', { name: /approve sending it to xAI once/ }).check();
    await page.getByRole('button', { name: 'Send to Grok' }).click();
    await page.getByText(/Grok Build is running; waiting for its answer/).waitFor();
    await page.locator('.msg-grok .live-tag').waitFor();
    await page.getByText('Discussion complete').waitFor();
    assert.equal(await page.locator('.sim-tag').count(), 0);
    assert.match(await page.locator('.msg-grok .live-tag').getAttribute('title'), /real reply from Grok Build; model: grok-0\.1-test/);
    assert.ok(!(await page.locator('body').innerText()).includes('HIDDEN-REASONING-SENTINEL'));
    assert.match(await page.locator('.live-section').innerText(), /4 live calls left of 5\./);
    await shot(page, '013A-4-grok-completed');
    await tab(page, 'Codex').click();
    await page.getByText('Ready for one question').waitFor(); // the Grok attempt did not use up the Codex check
    await page.reload();
    await page.locator('.msg-grok .live-tag').waitFor();
    assert.equal(w.launches().length, 1);
  });
});

test('E2E-L10 a Grok without any authorization is explained and cannot be sent; Claude stays available', { skip }, async () => {
  const w = await liveWorld('e2e-grok-blocked', THREE);
  await withApp(w, { hooks: { codexAuthorization: CODEX_AUTHORIZED, grokAuthorization: NOTHING_AUTHORIZED, approvedIdentities: w.hooks.approvedIdentities!.filter((a) => a.provider !== 'grok') } }, async (_app, page) => {
    await checkReady(page);
    await liveAsk(page);
    await page.getByRole('radio', { name: 'Grok', exact: true }).click();
    await page.locator('.live-section').getByRole('button', { name: 'Check readiness' }).click();
    await page.getByText(/0 live calls left of 0\./).waitFor();
    await page.getByLabel('Your question or message').fill('A question');
    await page.keyboard.press('Control+Enter');
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.locator('.live-checks summary').click();
    await page.locator('.live-section').scrollIntoViewIfNeeded();
    assert.match(await page.locator('.live-section').innerText(), /No live call is authorized/);
    await shot(page, '013A-5-grok-blocked');
    await page.getByRole('radio', { name: 'Claude', exact: true }).click();
    await confirm(page, 'A question');
    await page.locator('.msg-claude .live-tag').waitFor();
    assert.equal(w.launches().length, 1);
  });
});

test('E2E-L11 Grok failures are named plainly; a hostile Grok reply is shown as text; the narrow window works', { skip }, async () => {
  for (const [scenario, title] of [['quota', 'Usage limit reached.'], ['restricted', 'Grok Build did not finish.'], ['not-signed-in', 'Grok sign-in needed.'], ['tool', 'No usable answer.'], ['hostile', '']] as const) {
    const w = await liveWorld(`e2e-gk-${scenario}`, { grok: 'parts' });
    Object.assign(w.plan, { provider: 'grok', scenario: scenario === 'hostile' ? 'success' : scenario, ...(scenario === 'hostile' ? { reply: '<img src=x onerror="window.pwned = 2"> [click](javascript:window.pwned=3)' } : {}) });
    await withApp(w, ALL, async (_app, page) => {
      await tab(page, 'Grok').click();
      await checkReady(page);
      await page.setViewportSize({ width: 420, height: 860 });
      await liveAsk(page);
      assert.equal(await page.getByRole('radio', { name: 'Grok', exact: true }).getAttribute('aria-checked'), 'true', 'Live starts with the provider that is ready');
      await confirm(page, 'A question', 'Grok');
      if (scenario === 'hostile') {
        await page.getByText('Discussion complete').waitFor();
        const reply = page.locator('.msg-grok').first();
        assert.match(await reply.innerText(), /<img src=x/);
        assert.equal(await reply.locator('img, a, script').count(), 0);
        assert.equal(await page.evaluate('window.pwned === undefined'), true);
      } else {
        await page.locator('.run-end-bad').getByText(title).waitFor();
        assert.equal(await page.locator('.msg-agent').count(), 0);
      }
      assert.equal(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
    });
  }
});

/** What a browser meets when the connection has trouble while a live question runs. */
const TROUBLE = {
  'nothing special': null,
  /** The event stream never delivers anything, without an error. */
  'a silent stream': (page: any) => page.route('**/api/events', () => {}),
  /** The browser gives the stream up for good: this answer is no event stream. */
  'a stream that is refused': (page: any) => page.route('**/api/events', (r: any) => r.fulfill({ status: 503, body: '' })),
} as const;

test('E2E-L12 a Grok timeout reaches the open page without a refresh, with every step, the folder finding and the details; also when events are missed', { skip }, async () => {
  for (const [what, prepare] of Object.entries(TROUBLE)) {
    const w = await liveWorld('e2e-timeout', { grok: 'parts' });
    Object.assign(w.plan, { provider: 'grok', scenario: 'adds-configuration-hang' });
    await withApp(w, { ...ALL, policy: { providerTimeoutMs: 6_000 } }, async (_app, page) => {
      await tab(page, 'Grok').click();
      await checkReady(page);
      await liveAsk(page);
      if (prepare !== null) {
        await prepare(page);
        await page.reload(); // the page now lives with this trouble from its start
        await page.waitForSelector('.ws-head');
        await page.getByRole('button', { name: 'General', exact: true }).click();
        await tab(page, 'Grok').click();
        await page.getByText('Ready for one question').waitFor();
        await liveAsk(page);
      }
      await confirm(page, 'What is 23 x 31?', 'Grok');
      await page.evaluate('window.samePage = true');
      const steps = page.getByRole('list', { name: 'Steps of this live question' });
      await steps.locator('[aria-current=step]').getByText(/Grok Build is running; waiting for its answer/).waitFor();
      assert.equal(await steps.locator('.lp-done').count(), 3, 'the steps before are done');
      assert.doesNotMatch(await steps.innerText(), /thinking|generating|%/i);
      assert.match(await page.locator('.live-progress').innerText(), /0:0\d of at most 0:06[\s\S]*since you sent it/);
      assert.doesNotMatch(await page.locator('.live-section').innerText(), /Checking/, 'the panel no longer says that it is checking');
      if (prepare === null) await shot(page, '013C-1-waiting');
      await page.locator('.run-end-bad').getByText('Timed out.').waitFor();
      const failed = await page.locator('.attempt-failed').innerText();
      assert.match(failed, /did not finish within 6 seconds and was stopped\. Its provider folder also changed during the attempt/, what);
      assert.match(failed, /No answer was accepted/);
      await page.locator('.attempt-details summary').click();
      assert.match(await page.locator('.attempt-details').innerText(), /timeout-without-any-output[\s\S]*home-configuration-added[\s\S]*http1\.1 \(what was used is not reported\)/);
      assert.equal(await page.locator('.msg-agent').count(), 0);
      assert.equal(await page.evaluate('window.samePage'), true, 'never reloaded');
      if (prepare === null) await shot(page, '013C-2-timed-out');
      assert.match(await page.locator('.live-section').innerText(), /4 live calls left of 5\./);
    });
  }
});

test('E2E-L13 the read at the end fails twice: the page still reaches the final state; Stop works while reads fail', { skip }, async () => {
  const w = await liveWorld('e2e-reads', { grok: 'parts' });
  Object.assign(w.plan, { provider: 'grok', scenario: 'hang' });
  await withApp(w, { ...ALL, policy: { providerTimeoutMs: 1_500 } }, async (_app, page) => {
    await tab(page, 'Grok').click();
    await checkReady(page);
    await liveAsk(page);
    await confirm(page, 'A question', 'Grok');
    await page.getByText(/Grok Build is running/).waitFor();
    let failed = 0;
    await page.route('**/api/state', (r: any) => (failed < 2 ? (failed++, r.abort()) : r.continue()));
    await page.locator('.run-end-bad').getByText('Timed out.').waitFor();
    assert.equal(failed, 2);
  });
  await withApp(w, ALL, async (_app, page) => {
    await tab(page, 'Grok').click();
    await checkReady(page);
    await liveAsk(page);
    await confirm(page, 'A question', 'Grok');
    await page.getByText(/Grok Build is running/).waitFor();
    await page.route('**/api/state', (r: any) => r.abort());
    await page.getByRole('button', { name: 'Stop the discussion' }).first().click();
    await new Promise((r) => setTimeout(r, 300));
    await page.unroute('**/api/state');
    await page.locator('.run-end-bad').getByText('Stopped.').waitFor();
    assert.equal(await page.locator('.msg-agent').count(), 0);
  });
});

test('E2E-L14 the text Eric approves for Grok holds the fixed instructions and the question in marked parts, and is exactly what is sent (013D)', { skip }, async () => {
  const w = await liveWorld('e2e-grok-text', THREE);
  w.plan.provider = 'grok';
  await withApp(w, ALL, async (_app, page) => {
    const question = 'Reply with exactly two lines.\nOn the second line write the number that results from multiplying 23 by 31.';
    await tab(page, 'Grok').click();
    await checkReady(page);
    await liveAsk(page);
    await page.getByRole('radio', { name: 'Grok', exact: true }).click();
    await page.getByLabel('Your question or message').fill(question);
    await page.keyboard.press('Control+Enter');
    const dlg = page.getByRole('dialog', { name: 'Send this to Grok?' });
    await dlg.waitFor();
    const shown: string = await dlg.getByLabel('Exact text to send').textContent();
    assert.match(shown, /^You are Grok, taking part in Boardroom[\s\S]*\] TASK\nAnswer the question\.\n[\s\S]*\] QUESTION from Eric\nReply with exactly two lines\.\n/);
    assert.equal(await dlg.getByText('Fixed instructions sent with it').count(), 0, 'nothing is sent beside it');
    await dlg.getByText(/fixed instructions are at the beginning of this text\. They are a request to Grok/).waitFor();
    await shot(page, '013D-1-exact-text');
    assert.equal(w.launches().length, 0);
    await dlg.getByRole('checkbox', { name: /approve sending/ }).check();
    await dlg.getByRole('button', { name: 'Send to Grok' }).click();
    await page.getByText('Discussion complete').waitFor();
    assert.deepEqual(w.launches().map((l) => l.stdin), [shown]);
  });
});

test('E2E-L15 Grok shows its own 300 seconds before and during a question; start-up lines are never called an answer (014B)', { skip }, async () => {
  const w = await liveWorld('e2e-limits', { codex: 'home', grok: 'parts' });
  Object.assign(w.plan, { provider: 'grok', scenario: 'partial-hang' });
  await withApp(w, ALL, async (_app, page) => {
    await tab(page, 'Grok').click();
    await checkReady(page);
    await liveAsk(page);
    const box = page.getByLabel('Your question or message');
    await box.fill('What is 23 x 31?');
    await page.keyboard.press('Control+Enter');
    const dlg = page.getByRole('dialog', { name: 'Send this to Grok?' });
    await dlg.waitFor();
    const said = await dlg.innerText();
    assert.match(said, /gets up to 300 seconds; with the safety checks the whole step ends within 9 minutes/);
    assert.match(said, /You are Grok, taking part in Boardroom[\s\S]*What is 23 x 31\?/, 'the complete composed text');
    await shot(page, '014B-1-grok-dialog');
    await dlg.getByRole('checkbox', { name: /approve sending/ }).check();
    await dlg.getByRole('button', { name: 'Send to Grok' }).click();
    await page.locator('.live-progress').getByText(/0:0\d of at most 5:00/).waitFor();
    await shot(page, '014B-2-grok-running');
    await page.getByRole('button', { name: 'Stop the discussion' }).first().click();
    await page.locator('.run-end-bad').getByText('Stopped.').waitFor();
  });
  await withApp(w, { ...ALL, policy: { providerTimeoutMs: 3_000 } }, async (_app, page) => {
    await tab(page, 'Grok').click();
    await checkReady(page);
    await liveAsk(page);
    await confirm(page, 'What is 23 x 31?', 'Grok');
    await page.locator('.run-end-bad').getByText('Timed out.').waitFor();
    const failed = await page.locator('.attempt-failed').innerText();
    assert.match(failed, /It started and reported that it was ready, but no part of an answer arrived\./);
    assert.doesNotMatch(failed, /begun to print/);
    await page.locator('.attempt-details summary').click();
    assert.match(await page.locator('.attempt-details').innerText(), /timeout-after-start-lines-only[\s\S]*system 1[\s\S]*Answer text\s+none/);
    await shot(page, '014B-3-start-lines-only');
  });
});
