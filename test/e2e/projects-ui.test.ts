/**
 * Browser tests of projects and snapshots (Assignment 016C): the built client, the
 * real server and storage code, an invented project and simulated Windows
 * permissions. Cloud-only like the other browser suites.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test, type TestContext } from 'node:test';
import type { ProjectService } from '../../src/projects/service.ts';
import { PLANTED, type ServiceWorld, serviceWorld } from '../projects/support.ts';
import { snapshotTree, writeFile } from '../readiness/helpers.ts';
import { REPO, startApp, type App } from '../web/helpers.ts';

const DIST = path.join(REPO, 'web', 'dist');
const SHOTS = process.env.BOARDROOM_E2E_SHOTS ?? null;
let pw: { chromium: { launch(o?: object): Promise<any> } } | null = null;
try {
  pw = createRequire(import.meta.url)('playwright') as typeof pw;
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

/** A refused command answers 409, which Chromium notes in its console; the page shows the reason. */
async function open(t: TestContext, prefix: string, viewport = { width: 1440, height: 900 }): Promise<{ app: App; x: ServiceWorld; page: any; errors: string[] }> {
  let x!: ServiceWorld;
  const app = await startApp({ staticDir: DIST, projects: async (db): Promise<ProjectService> => (x = await serviceWorld(prefix, { db })).service });
  const ctx = await browser.newContext({ viewport, baseURL: app.origin, deviceScaleFactor: SHOTS === null ? 1 : 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  t.after(async () => {
    await ctx.close();
    await app.close();
  });
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(String(e)));
  page.on('console', (m: any) => { if (m.type() === 'error' && !/409 \(Conflict\)/.test(m.text())) errors.push(m.text()); });
  await page.goto('/launch/test-launch-token-0123456789');
  await page.waitForSelector('.ws-head');
  return { app, x, page, errors };
}
async function shot(page: any, name: string, full?: string): Promise<void> {
  if (SHOTS === null) return;
  if (full !== undefined) {
    // The page scrolls inside the window: make the window as high as its content for the picture.
    const size = page.viewportSize();
    const extra = await page.locator(full).evaluate((e: any) => e.scrollHeight - e.clientHeight);
    await page.setViewportSize({ width: size.width, height: size.height + Math.max(0, extra) });
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    await page.setViewportSize(size);
  } else await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function create(page: any, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Connect a project' }).first().click();
  await page.getByLabel('Project name').fill(name);
  await page.keyboard.press('Enter');
  await page.getByText('Choose the project folder').waitFor();
}
async function connect(page: any, folder: string): Promise<void> {
  await page.getByLabel(/Full path of the folder/).fill(folder);
  await page.getByRole('button', { name: 'Connect this folder' }).click();
  await page.getByText('The folder is connected. Nothing has been copied.').waitFor();
}

test('E2E-P1 connect, look, store, read, search, refresh and delete; the folder stays as it was', { skip }, async (t) => {
  const { x, page, errors } = await open(t, 'e2e');
  // The simulated paths are long; the pictures show them as they are.
  const before = snapshotTree(x.folder);
  await page.getByRole('button', { name: 'Connect a project' }).first().click();
  await page.getByLabel('Project name').fill('Bakery planner');
  await shot(page, '01-new-project');
  await page.keyboard.press('Enter');
  await page.getByText('Choose the project folder').waitFor();
  await page.getByLabel(/Full path of the folder/).fill(`${x.folder}-missing`);
  await page.getByRole('button', { name: 'Connect this folder' }).click();
  await page.getByText('There is no folder with this path.').waitFor();
  await page.getByLabel(/Full path of the folder/).fill(x.folder);
  await shot(page, '02-choose-folder');
  await connect(page, x.folder);
  await shot(page, '03-connected');
  await page.getByRole('button', { name: 'Look at the folder' }).click();
  const preview = page.getByRole('region', { name: 'Preview' });
  await preview.waitFor();
  await preview.getByText('Protected: never read into a snapshot').waitFor();
  await preview.getByText('src/config.ts').first().waitFor();
  assert.equal(await page.getByText(PLANTED.password).count(), 0);
  await preview.getByText('All files and folders').click();
  await preview.getByRole('button', { name: /^▸?\s*src/ }).click();
  await preview.getByText('orders.ts').waitFor();
  await shot(page, '04-scope-review', '.pj-scroll');
  await preview.getByRole('button', { name: 'Store this snapshot' }).click();
  await page.getByRole('button', { name: 'Open S-1' }).waitFor();
  assert.deepEqual(snapshotTree(x.folder), before);
  await shot(page, '05-snapshots');

  await page.getByRole('button', { name: 'Open S-1' }).click();
  await page.getByRole('button', { name: /^▸?\s*src/ }).click();
  await page.getByRole('button', { name: /config\.ts/ }).click();
  await page.getByText('[line withheld: possible secret]').waitFor();
  assert.match(await page.locator('.viewer-numbers').innerText(), /^1\n2\n3$/);
  await shot(page, '06-withheld-line');
  await page.getByRole('radio', { name: 'Text' }).check();
  await page.getByLabel('Search in the text').fill('oven');
  await page.keyboard.press('Enter');
  await page.getByText(/places in 2 files/).waitFor();
  await page.locator('.is-hit').last().click();
  await page.getByText('return Math.ceil').last().waitFor();
  await shot(page, '07-text-search');
  await page.getByRole('radio', { name: 'Names' }).check();
  await page.getByLabel('Search file names').fill('bäcker');
  await page.keyboard.press('Enter');
  await page.getByText(/1 file with/).waitFor();
  await page.locator('.hits .tree-row').click();
  await page.getByText('Größe der Bleche: 40 × 60').waitFor();
  await page.getByRole('button', { name: 'Show all files' }).click();

  writeFile(path.join(x.folder, 'src', 'flour.ts'), 'export const FLOUR = 1;\n');
  fs.appendFileSync(path.join(x.folder, 'src', 'orders.ts'), '// changed later\n');
  fs.unlinkSync(path.join(x.folder, 'keep.log'));
  await page.getByRole('button', { name: 'Sources and snapshot' }).click();
  await page.getByRole('button', { name: 'Check for changes and refresh' }).click();
  await page.getByText('1 new, 1 changed, 1 gone.').waitFor();
  await page.getByText('The folder has 3 newer changes').waitFor();
  await shot(page, '08-refresh', '.pj-scroll');
  await page.getByRole('button', { name: 'Store this snapshot' }).click();
  await page.getByRole('button', { name: 'Open S-2' }).waitFor();
  await page.getByRole('button', { name: 'Bakery planner' }).first().click();
  await page.getByText('Not available in this version').waitFor();
  await shot(page, '09-overview');
  await page.getByRole('button', { name: 'Permissions' }).click();
  await page.getByText('No provider may receive anything from this project.').waitFor();
  await shot(page, '10-permissions');
  await page.getByRole('button', { name: /^Memory/ }).click();
  await page.getByText('Memory: not available yet').waitFor();
  await page.getByRole('button', { name: /^Investigations/ }).click();
  await page.getByText('Investigations: not available yet').waitFor();
  await shot(page, '11-not-available');

  await page.getByRole('button', { name: 'Sources and snapshot' }).click();
  await page.getByRole('button', { name: 'Delete S-1' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete S-1?' });
  await dialog.getByLabel('Type its number to confirm').fill('S-2');
  assert.equal(await dialog.getByRole('button', { name: 'Delete snapshot' }).isDisabled(), true);
  await dialog.getByLabel('Type its number to confirm').fill('S-1');
  await shot(page, '12-delete-snapshot');
  await dialog.getByRole('button', { name: 'Delete snapshot' }).click();
  await page.getByText("S-1 was deleted from Boardroom's storage.").waitFor();
  assert.equal(await page.getByRole('button', { name: 'Open S-1' }).count(), 0);
  await page.getByRole('button', { name: 'Bakery planner' }).first().click();
  await page.getByRole('button', { name: 'Delete project…' }).click();
  await page.getByLabel('Type the project name to confirm').fill('Bakery planner');
  await page.getByRole('button', { name: 'Delete project', exact: true }).click();
  await page.getByRole('button', { name: 'Connect a project' }).nth(1).waitFor();
  assert.ok(fs.existsSync(path.join(x.folder, 'README.md')));
  assert.deepEqual(errors, []);
});

test('E2E-P2 scope choices, a second tab, a channel with its project, and hostile content shown as text', { skip }, async (t) => {
  const { x, page, errors } = await open(t, 'e2e-two');
  writeFile(path.join(x.folder, 'page.html'), '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">\nabc\u202edef\n');
  await page.getByRole('button', { name: 'Create channel' }).click();
  await page.getByPlaceholder('New channel name').fill('Ovens');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Ovens', exact: true }).waitFor();
  await create(page, 'Bakery planner');
  const tab = await page.context().newPage();
  await tab.goto('/');
  await tab.getByRole('button', { name: 'Bakery planner' }).click();
  await connect(page, x.folder);
  await page.getByText('Choose what is left out').click();
  await page.getByRole('checkbox', { name: 'Build output and caches' }).check();
  await page.getByLabel(/Also leave out/).fill('docs/\n!x');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('an entry can only leave something out').waitFor();
  await page.getByLabel(/Also leave out/).fill('docs/');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByText('Choose what is left out (changed by you)').waitFor();
  await page.getByRole('button', { name: 'Look at the folder' }).click();
  await page.getByText('Left out by your own list.').first().waitFor();
  await page.getByRole('button', { name: 'Store this snapshot' }).click();
  await tab.getByRole('button', { name: 'Open S-1' }).waitFor();
  await tab.getByRole('button', { name: 'Open S-1' }).click();
  await tab.getByRole('button', { name: /page\.html/ }).click();
  await tab.getByText('<script>window.__pwned = 1</script>').waitFor();
  await tab.getByText('abc\ufffddef').waitFor();
  assert.equal(await tab.evaluate('window.__pwned'), undefined);
  await page.getByRole('button', { name: 'Bakery planner' }).first().click();
  await page.getByLabel('Channel to connect').selectOption({ label: '#Ovens' });
  await page.getByRole('button', { name: 'Connect channel' }).click();
  await page.getByRole('button', { name: 'Disconnect #Ovens' }).waitFor();
  await page.locator('.nav-project').waitFor();
  await page.getByRole('button', { name: '#Ovens', exact: true }).click();
  await page.locator('.composer').waitFor();
  assert.deepEqual(errors, []);
});

test('E2E-P3 keyboard only and a narrow window', { skip }, async (t) => {
  const { x, page, errors } = await open(t, 'e2e-small', { width: 390, height: 780 });
  const press = async (...keys: string[]): Promise<void> => { for (const k of keys) await page.keyboard.press(k); };
  /** Tab until the wanted element has the focus. */
  const reach = async (name: RegExp): Promise<void> => {
    for (let i = 0; i < 60; i++) {
      const at = await page.evaluate("document.activeElement === document.body ? '' : (document.activeElement.getAttribute('aria-label') || document.activeElement.labels?.[0]?.innerText || document.activeElement.innerText || '')");
      if (name.test(at)) return;
      await press('Tab');
    }
    assert.fail(`not reachable with Tab: ${name}`);
  };
  await reach(/Open navigation/);
  await press('Enter');
  await page.evaluate('document.activeElement.blur()');
  await reach(/Connect a project/);
  await press('Enter');
  await page.keyboard.type('Bakery planner');
  await press('Enter');
  await page.getByText('Choose the project folder').waitFor();
  await reach(/Full path/);
  await page.keyboard.type(x.folder);
  await press('Enter');
  await page.getByText('The folder is connected.').waitFor();
  await page.evaluate('document.activeElement.blur()');
  await reach(/Look at the folder/);
  await press('Enter');
  await page.getByRole('region', { name: 'Preview' }).waitFor();
  await reach(/Store this snapshot/);
  await press('Enter');
  await page.getByRole('button', { name: 'Open S-1' }).waitFor();
  await page.evaluate('document.activeElement.blur()');
  await reach(/Open S-1/);
  await press('Enter');
  await page.getByRole('button', { name: /README\.md/ }).waitFor(); // the keys must not be faster than the page
  await reach(/README\.md/);
  await press('Enter');
  await page.getByText('Plans how much bread to bake.').waitFor();
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'no sideways scrolling');
  await shot(page, '13-narrow');
  assert.deepEqual(errors, []);
});
