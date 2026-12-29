/** PJ-42 to PJ-44 (Assignment 016C): projects through the local server: its protections, its addresses, and discussions that stay as they were. */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FolderView, ProjectsView, ProjectView, StoredFile, TextHits } from '../../src/projects/api-types.ts';
import type { ProjectService } from '../../src/projects/service.ts';
import { type App, channel, cmd, get, post, raw, startApp, stream, until } from '../web/helpers.ts';
import { PLANTED, type ServiceWorld, serviceWorld } from './support.ts';

async function app(t: TestContext, prefix: string): Promise<{ a: App; x: ServiceWorld }> {
  let x!: ServiceWorld;
  const a = await startApp({ projects: async (db): Promise<ProjectService> => (x = await serviceWorld(prefix, { db })).service });
  t.after(() => a.close());
  return { a, x };
}
const command = async (a: App, x: ServiceWorld, c: Record<string, unknown>): Promise<any> => {
  const r = (await post(a, '/api/projects/commands', { actor: 'human', ...c })).json();
  await x.service.idle();
  return r;
};

test('PJ-42 the whole way through the server, with updates for every tab', async (t) => {
  const { a, x } = await app(t, 'http');
  const tab = await stream(a);
  const id = (await command(a, x, { kind: 'create-project', name: 'Bakery planner' })).projectId as string;
  await tab.waitFor((e) => e.type === 'change' && e.scope === 'projects');
  await command(a, x, { kind: 'connect-folder', projectId: id, path: x.folder });
  await command(a, x, { kind: 'inspect', projectId: id });
  const p = (await get(a, `/api/projects/${id}`)).json() as ProjectView;
  assert.equal((await get(a, `/api/projects/${id}/preview?folder=src`)).json().files.length, 2);
  await command(a, x, { kind: 'capture', projectId: id, confirmedDigest: p.preview!.digest });
  const at = `/api/projects/${id}/snapshots/1`;
  assert.deepEqual(((await get(a, `${at}/folder?folder=`)).json() as FolderView).folders.map((f) => f.name), ['data', 'docs', 'keys', 'src']);
  assert.match(((await get(a, `${at}/file?path=${encodeURIComponent('docs/bäcker.md')}`)).json() as StoredFile).text, /Größe/);
  assert.deepEqual((await get(a, `${at}/names?q=oven`)).json().paths, ['docs/decisions/0001-one-oven.md', 'src/oven/plan.ts']);
  assert.equal(((await get(a, `${at}/text?q=OVEN&case=1`)).json() as TextHits).hits.length, 2);
  assert.ok((await get(a, `${at}/left-out`)).json().length > 5);
  assert.equal((await get(a, `${at}/text?q=o`)).status, 400);
  for (const what of ['', '/preview?folder=', '/snapshots/1/folder?folder=', '/snapshots/1/text?q=Kuchen', '/snapshots/1/left-out']) {
    const body = (await get(a, `/api/projects/${id}${what}`)).body;
    for (const secret of Object.values(PLANTED)) assert.ok(!body.includes(secret), what);
  }
  tab.close();
  });

test('PJ-43 the same protections as every other address, and no way to a file outside a snapshot', async (t) => {
  const { a, x } = await app(t, 'guard');
  const id = (await command(a, x, { kind: 'create-project', name: 'P' })).projectId as string;
  const body = JSON.stringify({ actor: 'human', kind: 'create-project', name: 'Q' });
  const headers = { cookie: a.cookie, origin: a.origin, 'x-boardroom-csrf': a.session.csrf, 'content-type': 'application/json' };
  const send = async (h: Record<string, string>): Promise<number> => (await raw(a.port, { method: 'POST', path: '/api/projects/commands', headers: h, body })).status;
  assert.equal((await raw(a.port, { path: '/api/projects' })).status, 401);
  assert.equal(await send({ ...headers, cookie: '' }), 401);
  assert.equal(await send({ ...headers, 'x-boardroom-csrf': 'x' }), 403);
  assert.equal(await send({ ...headers, origin: 'http://example.invalid' }), 403);
  assert.equal(await send({ ...headers, host: 'example.invalid' }), 421);
  assert.equal(await send({ ...headers, 'content-type': 'text/plain' }), 415);
  assert.equal((await get(a, `/api/projects/${id}`, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal(((await get(a, '/api/projects')).json() as ProjectsView).projects.length, 1, 'none of them did anything');
  for (const p of ['/api/projects/..%2f..%2fx', `/api/projects/${id}/snapshots/1/raw`, `/api/projects/${id}/snapshots/x/file`, `/api/projects/${id}/files?path=C:%5C`]) assert.equal((await get(a, p)).status, 400, p);
  for (const p of [`/api/projects/${id}/snapshots/1/file?path=${encodeURIComponent('../../../etc/passwd')}`, `/api/projects/proj_${'0'.repeat(32)}`, `/api/projects/${id}/snapshots/1/folder?folder=`]) assert.equal((await get(a, p)).status, 404, p);
  assert.equal((await post(a, '/api/projects/commands', { actor: 'agent', kind: 'create-project', name: 'Q' })).status, 400);
  assert.equal((await post(a, '/api/projects/commands', { actor: 'human', kind: 'delete-project', projectId: id, confirmName: 'p' })).status, 409);
    const none = await startApp();
  assert.equal((await get(none, '/api/projects')).status, 404);
  assert.equal((await post(none, '/api/projects/commands', { actor: 'human', kind: 'create-project', name: 'Q' })).status, 409);
  await none.close();
});

test('PJ-44 a discussion in a connected channel receives nothing from the project, and the channel can be deleted as before', async (t) => {
  const { a, x } = await app(t, 'talk');
  const id = (await command(a, x, { kind: 'create-project', name: 'Bakery planner' })).projectId as string;
  await command(a, x, { kind: 'connect-folder', projectId: id, path: x.folder });
  await command(a, x, { kind: 'inspect', projectId: id });
  await command(a, x, { kind: 'capture', projectId: id, confirmedDigest: ((await get(a, `/api/projects/${id}`)).json() as ProjectView).preview!.digest });
  const ch = await channel(a, 'Ovens');
  await command(a, x, { kind: 'connect-channel', projectId: id, channelId: ch });
  const start = { channelId: ch, mode: 'council', question: 'How many ovens?', contextMessageIds: [] };
  const p = (await post(a, '/api/preview', start)).json();
  assert.equal(p.ok, true, JSON.stringify(p));
  const r = await cmd(a, { kind: 'start-run', requestId: 'request-000001', ...start });
  assert.equal(r.ok, true, JSON.stringify(r));
  await until(() => (a.db.prepare("SELECT status FROM runs WHERE status = 'completed'").get() !== undefined ? true : null));
  const all = JSON.stringify([p, a.control.calls, a.db.prepare('SELECT * FROM messages').all()]);
  assert.doesNotMatch(all, /Bakery|trays|bakery-planner|S-1/i);
  assert.equal(a.control.calls.length, 6);
  assert.equal((await cmd(a, { kind: 'delete-channel', channelId: ch, confirmName: 'Ovens' })).ok, true);
  assert.deepEqual(((await get(a, `/api/projects/${id}`)).json() as ProjectView).channels, []);
  assert.equal(((await get(a, `/api/projects/${id}`)).json() as ProjectView).snapshots.length, 1);
  });
