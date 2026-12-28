/**
 * Browser tests of the Boardroom application (Assignment 007A, M3).
 *
 * The real server, coordinator and SQLite run in-process with SIMULATED
 * adapters; Chromium (Playwright) drives the built client from web/dist.
 * Cloud-only: Playwright is not a project dependency. When it cannot be loaded
 * the suite is skipped and says so; it never runs a real provider.
 *
 * Prerequisite: npm run boardroom:install (builds web/dist).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';
import type { ProviderAdapter, ProviderId } from '../../src/app/providers/contract.ts';
import { newSimulationControl, simulatedAdapters } from '../../src/app/providers/simulated.ts';
import { store } from '../../src/app/store.ts';
import { REPO, startApp, tempDir, until, type App } from '../web/helpers.ts';

const DIST = path.join(REPO, 'web', 'dist');
const SHOTS = process.env.BOARDROOM_E2E_SHOTS ?? null;

type Pw = { chromium: { launch(o?: object): Promise<any> } };
let pw: Pw | null = null;
try {
  pw = createRequire(import.meta.url)('playwright') as Pw;
} catch {
  pw = null;
}
const skip = pw === null ? 'Playwright is not available on this machine (cloud-only browser suite)' : !fs.existsSync(path.join(DIST, 'index.html')) ? 'web/dist is not built: run npm run boardroom:install' : false;

let browser: any;
before(async () => {
  if (skip === false) browser = await pw!.chromium.launch();
});
after(async () => {
  await browser?.close();
});

const HOSTILE = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2"> [click me](javascript:window.__pwned=3)';
const LONG = ['## Long simulated reply', '', ...Array.from({ length: 40 }, (_, i) => `- Point ${i + 1}: a deliberately long simulated line so the reply needs collapsing.`), '', '```ts', 'const answer: number = 42;', 'console.log(answer);', '```', '', HOSTILE].join('\n');

/** Simulated adapters; questions containing RICH get a long Markdown reply with code and hostile HTML. */
function richAdapters(delayMs: number): Record<ProviderId, ProviderAdapter> {
  const control = newSimulationControl({ delayMs });
  const base = simulatedAdapters(control);
  const wrap = (a: ProviderAdapter): ProviderAdapter => ({
    id: a.id, simulated: true, probe: () => a.probe(),
    async invoke(req) {
      const r = await a.invoke(req);
      const q = req.items.find((i) => i.kind === 'question')?.text ?? '';
      return r.outcome === 'success' && q.includes('RICH') ? { ...r, replyText: LONG } : r;
    },
  });
  return { codex: wrap(base.codex), claude: wrap(base.claude), grok: wrap(base.grok) };
}

async function open(app: App, viewport = { width: 1440, height: 900 }): Promise<{ page: any; ctx: any }> {
  const ctx = await browser.newContext({ viewport, baseURL: app.origin, deviceScaleFactor: SHOTS === null ? 1 : 2 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: app.origin });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(String(e)));
  page.on('console', (m: any) => { if (m.type() === 'error') errors.push(m.text()); });
  (page as { errors?: string[] }).errors = errors;
  await page.goto('/launch/test-launch-token-0123456789');
  await page.waitForSelector('.ws-head');
  return { page, ctx };
}

async function createChannel(page: any, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Create channel' }).click();
  await page.getByPlaceholder('New channel name').fill(name);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name, exact: true }).waitFor();
}

async function startDiscussion(page: any, question: string, mode: 'Ask' | 'Council' = 'Council', provider?: string): Promise<void> {
  await page.getByRole('radio', { name: mode }).click();
  if (provider !== undefined) await page.getByRole('radio', { name: provider, exact: true }).click();
  await page.getByLabel('Your question or message').fill(question);
  await page.keyboard.press('Control+Enter');
  await page.getByRole('dialog', { name: 'Review before starting' }).waitFor();
  await page.getByRole('button', { name: `Start ${mode}` }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
}

async function shot(page: any, name: string): Promise<void> {
  if (SHOTS !== null) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test('E2E-01 without the launch link the browser sees only the sign-in gate', { skip }, async () => {
  const app = await startApp({ staticDir: DIST });
  try {
    const ctx = await browser.newContext({ baseURL: app.origin });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByText('Open Boardroom from the link printed in its terminal window').waitFor();
    assert.equal(await page.locator('.composer').count(), 0);
    await ctx.close();
  } finally {
    await app.close();
  }
});

test('E2E-02 Council with context preview, live timeline, sections and final synthesis; two tabs stay in step', { skip }, async () => {
  const app = await startApp({ staticDir: DIST, delayMs: 150 });
  try {
    const { page, ctx } = await open(app);
    await createChannel(page, 'Quillbrook Painting');
    await createChannel(page, 'General');
    await page.getByRole('button', { name: 'Quillbrook Painting', exact: true }).click();
    const box = page.getByLabel('Your question or message');
    await box.fill('We are a 3-painter company, booked 9 weeks out.');
    await page.getByRole('button', { name: 'Post note' }).click();
    await page.locator('.note .msg').first().waitFor();
    await page.locator('.pick input').first().check();
    await page.getByText('1 message as context').waitFor();

    // Preview before submission shows exactly the frozen history and plan.
    await page.getByRole('radio', { name: 'Council' }).click();
    await box.fill('Should we hire a fourth painter or buy a sprayer?');
    await page.keyboard.press('Control+Enter');
    const dlg = page.getByRole('dialog', { name: 'Review before starting' });
    await dlg.waitFor();
    assert.match(await dlg.innerText(), /#1 Eric: We are a 3-painter company/);
    assert.match(await dlg.innerText(), /Up to 6 attempts. If a required turn fails, the discussion ends as incomplete. No automatic retries./);
    assert.doesNotMatch(await dlg.innerText(), /pauses/);
    await dlg.getByRole('button', { name: 'Show the exact input for turn 1' }).click();
    assert.match(await dlg.locator('.pv-input').innerText(), /Question from Eric: Should we hire a fourth painter/);
    await shot(page, '01-preview');
    assert.equal(app.control.calls.length + store.runs(app.db, store.channels(app.db)[0]!.id).length, 0, 'the preview started nothing');

    // A second tab opened before the start follows the run live.
    const tab2 = await ctx.newPage();
    await tab2.goto('/');
    await tab2.getByRole('button', { name: 'Quillbrook Painting', exact: true }).click();
    await page.getByRole('button', { name: 'Start Council' }).click();
    await page.locator('.tl-active').waitFor();
    await tab2.locator('.tl-active').waitFor();
    await page.waitForFunction(() => (globalThis as any).document.querySelectorAll('.tl-completed').length >= 4);
    await shot(page, '02-council-running');
    await page.waitForFunction(() => (globalThis as any).document.querySelectorAll('.tl-completed').length === 6, null, { timeout: 15_000 });
    await tab2.waitForFunction(() => (globalThis as any).document.querySelectorAll('.tl-completed').length === 6, null, { timeout: 15_000 });
    assert.equal(await page.locator('.msg-summary').count(), 1, 'distinct final synthesis');
    assert.deepEqual(await page.locator('.section-divider').allInnerTexts(), ['CRITIQUE', 'REBUTTAL', 'FINAL SYNTHESIS']);
    assert.equal(await page.locator('.msg-agent .sim-tag').count(), 6, 'every agent reply is labelled simulated');
    assert.match(await page.locator('.inspector').innerText(), /0 of 6/);
    assert.match(await page.locator('.ws-head').innerText(), /Simulated/);
    assert.equal(await tab2.locator('.msg-agent').count(), 6);
    await shot(page, '03-council-complete');
    assert.deepEqual((page as { errors: string[] }).errors, []);
    await ctx.close();
  } finally {
    await app.close();
  }
});

test('E2E-03 refresh mid-run keeps the discussion; Pause, Resume and Stop work, Stop stays reachable with the inspector collapsed', { skip }, async () => {
  const app = await startApp({ staticDir: DIST, delayMs: 400 });
  try {
    const { page, ctx } = await open(app);
    await createChannel(page, 'Controls');
    await startDiscussion(page, 'Pause and stop me');
    await page.locator('.tl-active').waitFor();
    await page.reload();
    await page.locator('.tl-active').waitFor();
    assert.match(await page.locator('.ws-title h1').innerText(), /Pause and stop me/);

    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.getByText(/Paused before turn \d/).waitFor({ timeout: 5000 });
    const used = store.runs(app.db, store.channels(app.db)[0]!.id)[0]!.attempts_used;
    await page.waitForTimeout(900);
    assert.equal(store.runs(app.db, store.channels(app.db)[0]!.id)[0]!.attempts_used, used, 'paused: nothing dispatched');
    await page.getByRole('button', { name: 'Resume' }).click();
    await page.locator('.tl-active').waitFor();

    await page.getByRole('button', { name: 'Hide discussion details' }).click();
    const railStop = page.locator('.inspector.is-collapsed').getByRole('button', { name: 'Stop the discussion' });
    await railStop.waitFor();
    await shot(page, '04-inspector-collapsed');
    await railStop.click();
    await page.getByText(/^Stopped\./).waitFor({ timeout: 5000 });
    assert.match(await page.locator('.run-end-bad').innerText(), /No final verdict/);
    assert.equal(store.activeRun(app.db), undefined);
    await ctx.close();
  } finally {
    await app.close();
  }
});

test('E2E-04 restart: history reappears; an interrupted discussion is shown and must be reviewed before a new one', { skip }, async () => {
  const t = tempDir();
  try {
    const a = await startApp({ dbFile: t.file, staticDir: DIST, faults: { 2: 'hang' }, turnDeadlineMs: 60_000 });
    const first = await open(a);
    await createChannel(first.page, 'Restart');
    await startDiscussion(first.page, 'Survive a restart?');
    await until(() => a.control.calls.length === 2);
    // The instance goes away with the run still active (its lease is released, as after a clean exit).
    await a.server.close();
    a.lease.release();
    a.db.close();

    const b = await startApp({ dbFile: t.file, staticDir: DIST });
    try {
      const { page, ctx } = await open(b);
      await page.getByText(/^Interrupted\./).waitFor();
      assert.equal(await page.locator('.msg-agent').count(), 1, 'the turn completed before the restart is still there');
      assert.match(await page.locator('.composer').innerText(), /needs your review/);
      assert.ok(await page.locator('.send').isDisabled());
      await shot(page, '05-interrupted');
      // A-040-02: the channel cannot be deleted until the interrupted discussion is reviewed.
      await page.getByRole('button', { name: 'Channel options for Restart' }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      const dlg = page.getByRole('dialog', { name: 'Delete #Restart?' });
      await dlg.getByText(/interrupted discussion that you have not reviewed yet/).waitFor();
      await dlg.getByLabel('Channel name to confirm').fill('Restart');
      assert.ok(await dlg.getByRole('button', { name: 'Delete channel' }).isDisabled(), 'deletion is unavailable before the review');
      await shot(page, '09-delete-needs-review');
      await dlg.getByRole('button', { name: 'Review it' }).click();
      await dlg.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Mark interrupted discussion as reviewed' }).click();
      await page.locator('.composer-note').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Channel options for Restart' }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      const dlg2 = page.getByRole('dialog', { name: 'Delete #Restart?' });
      await dlg2.getByLabel('Channel name to confirm').fill('Restart');
      assert.equal(await dlg2.getByText(/not reviewed yet/).count(), 0);
      assert.ok(await dlg2.getByRole('button', { name: 'Delete channel' }).isEnabled(), 'available after the review');
      await dlg2.getByRole('button', { name: 'Cancel' }).click();
      await dlg2.waitFor({ state: 'detached' });
      await startDiscussion(page, 'After the review', 'Ask', 'Grok');
      await page.getByText('Discussion complete').waitFor();
      assert.equal(b.control.calls.length, 1, 'only the human-started Ask called a (simulated) provider');
      await ctx.close();
    } finally {
      await b.close();
    }
    await first.ctx.close();
  } finally {
    t.cleanup();
  }
});

test('E2E-05 untrusted replies render as inert text; long replies collapse; code blocks copy', { skip }, async () => {
  const app = await startApp({ staticDir: DIST, adapters: richAdapters(0) });
  try {
    const { page, ctx } = await open(app);
    await createChannel(page, 'Rendering');
    await startDiscussion(page, 'RICH content please', 'Ask', 'Codex');
    await page.getByText('Discussion complete').waitFor();
    const msg = page.locator('.msg-agent').first();
    await msg.getByRole('button', { name: /Show full reply/ }).waitFor();
    assert.ok(await msg.locator('.msg-text.is-clamped').count() === 1, 'collapsed');
    await msg.getByRole('button', { name: /Show full reply/ }).click();
    assert.equal(await msg.locator('.msg-text.is-clamped').count(), 0);
    assert.equal(await page.evaluate('window.__pwned'), undefined, 'nothing executed');
    assert.equal(await page.locator('.msg-text script, .msg-text img, .msg-text a, .msg-text iframe').count(), 0);
    // Shown literally (Markdown emphasis may apply to underscores, but no tag is ever created).
    assert.match(await msg.innerText(), /<script>window\.(__)?pwned = 1<\/script><img src=x onerror="window\./);
    assert.match(await msg.innerText(), /\[click me\]\(javascript:window\.__pwned=3\)/);
    await msg.getByRole('button', { name: 'Copy code' }).click();
    await msg.getByText('Copied').waitFor();
    assert.equal(await page.evaluate('navigator.clipboard.readText()'), 'const answer: number = 42;\nconsole.log(answer);');
    await shot(page, '06-rich-reply');
    await ctx.close();
  } finally {
    await app.close();
  }
});

test('E2E-06 channel rename and deletion need confirmation by name; other channels are untouched', { skip }, async () => {
  const app = await startApp({ staticDir: DIST });
  try {
    const { page, ctx } = await open(app);
    await createChannel(page, 'Keep me');
    await createChannel(page, 'Delete me');
    await page.getByRole('button', { name: 'Channel options for Delete me' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const input = page.locator('.name-form input');
    await input.fill('Delete me now');
    await input.press('Enter');
    await page.getByRole('button', { name: 'Delete me now', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Channel options for Delete me now' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    const dlg = page.getByRole('dialog', { name: 'Delete #Delete me now?' });
    await dlg.waitFor();
    assert.match(await dlg.innerText(), /does not remove copies a provider may keep/);
    const del = dlg.getByRole('button', { name: 'Delete channel' });
    assert.ok(await del.isDisabled());
    await dlg.getByLabel('Channel name to confirm').fill('delete me now');
    assert.ok(await del.isDisabled(), 'exact name required');
    await dlg.getByLabel('Channel name to confirm').fill('Delete me now');
    await del.click();
    await dlg.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Delete me now', exact: true }).waitFor({ state: 'detached' });
    assert.deepEqual(store.channels(app.db).map((c) => c.name), ['Keep me']);
    await ctx.close();
  } finally {
    await app.close();
  }
});

test('E2E-07 narrow screens: no horizontal overflow, readable transcript, Stop in the header, drawers for navigation and details', { skip }, async () => {
  const app = await startApp({ staticDir: DIST, delayMs: 300 });
  try {
    const { page, ctx } = await open(app, { width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('button', { name: 'Create channel' }).click();
    await page.getByPlaceholder('New channel name').fill('Phone');
    await page.keyboard.press('Enter');
    // Creating a channel selects it and closes the navigation drawer.
    await page.locator('.ws-title h1', { hasText: 'Phone' }).waitFor();
    assert.equal(await page.locator('.sidebar').count(), 0);
    await startDiscussion(page, 'Small screen?');
    const stop = page.locator('.ws-head').getByRole('button', { name: 'Stop the discussion' });
    await stop.waitFor();
    assert.ok(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'no horizontal scrolling');
    await page.locator('.msg-agent').first().waitFor();
    await shot(page, '07-narrow-running');
    await page.getByRole('button', { name: 'Show discussion details' }).click();
    await page.locator('.inspector .timeline').waitFor();
    await shot(page, '08-narrow-inspector');
    await page.locator('.scrim').click({ position: { x: 10, y: 400 } });
    await stop.click();
    await page.getByText(/^Stopped\./).waitFor({ timeout: 5000 });
    for (const w of [768, 1024, 1280]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(100);
      assert.ok(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), `no overflow at ${w}px`);
      assert.ok(await page.locator('.composer').isVisible(), `composer visible at ${w}px`);
    }
    await ctx.close();
  } finally {
    await app.close();
  }
});
