/**
 * The case bodies of X0 (Assignment 016C). Invented files only. Each body uses
 * the production project code of src/projects and src/app and acts only at a
 * step of that code (a file is opened, a folder was listed), never after a
 * delay. Source files are removed by the case itself (Tree); what Boardroom
 * created is registered in the case base and removed by the session's cleanup.
 */
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, SchemaTooNewError } from '../../src/app/db.ts';
import { contentDigest, copyBeforeUpdate } from '../../src/app/safety-copy.ts';
import { MIGRATIONS } from '../../src/app/schema.ts';
import { store } from '../../src/app/store.ts';
import { InspectionStopped } from '../../src/projects/inspect.ts';
import { LIMITS } from '../../src/projects/rules.ts';
import { ATTRIBUTE_ONLINE_ONLY } from '../../src/projects/windows-lister.ts';
import type { CaseBody } from '../native-attempts/cases.ts';
import type { Claims } from '../native-attempts/support/claims.ts';
import { HarnessError } from '../native-s3/support/case.ts';
import { Bench, look, source, watch } from './support/bench.ts';
import { Tree } from './support/tree.ts';
import type { OpenWorld, World } from './support/world.ts';

/** An invented value in the form of a password. It opens nothing. */
const PLANTED = 'Kuchen-4711-Geheim';
const LONG = `${'long-folder-name-'.repeat(6)}/${'another-long-folder-name-'.repeat(5)}/${'and-one-more-'.repeat(6)}`;
const UNUSUAL = ['bäcker größe.md', 'plan [old] (1) & more.txt', "it's $HOME %PATH% `x`.txt", 'レシピ 🥖.md', '.hidden-note.txt'];

/** How an older form answers: only SchemaTooNewError is the refusal that counts; any other error is another problem (A-073-01). */
export function refusalOf(open: () => void): string {
  try {
    open();
    return 'accepted';
  } catch (e) {
    return e instanceof SchemaTooNewError ? 'SchemaTooNewError' : 'another error';
  }
}

function bakery(t: Tree): void {
  t.file('README.md', '# Bakery planner\n\nPlans how much bread to bake.\n');
  t.file('package.json', '{ "name": "bakery-planner" }\n');
  t.file('src/orders.ts', 'export interface Order {\n  bread: string;\n  loaves: number;\n}\n');
  t.file('src/oven/plan.ts', '// The oven takes 40 loaves.\nexport const OVEN = 40;\n');
  t.file('src/config.ts', `export const region = 'north';\nexport const password = '${PLANTED}';\n`);
  t.file('.env', `DATABASE_PASSWORD=${PLANTED}\n`);
  t.file('node_modules/left-pad/index.js', 'module.exports = 1;\n');
  t.file('.git/config', '[core]\n');
  t.file('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  t.file('big.txt', Buffer.alloc(LIMITS.fileBytes + 1, 'a'));
  t.file('data/orders.sqlite', 'SQLite format 3\0 invented');
}
const list = (x: Iterable<string>): string => [...x].sort().join('|');
const holdsText = (file: string, text: string): boolean => fs.readFileSync(file).includes(Buffer.from(text, 'utf8'));
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** Runs a case and removes its source files in any case; a refusal to remove one ends the session. */
const withTrees = async (claims: Claims, w: World, names: readonly string[], f: (...t: Tree[]) => Promise<void>): Promise<null> => {
  const trees = names.map((n) => new Tree(w, n));
  try {
    await f(...trees);
  } finally {
    try {
      for (const t of trees) t.remove();
    } finally {
      for (const t of trees) claims.note(t.account());
    }
  }
  return null;
};

export function bodies(open: OpenWorld): Readonly<Record<string, CaseBody>> {
  const ordinary: CaseBody = async ({ base, claims }) => {
    const w = await open(base);
    return withTrees(claims, w, ['p'], async (t) => {
      bakery(t!);
      for (const n of UNUSUAL) t!.file(`names/${n}`, `${n}\n`);
      t!.file(`${LONG}/deep.txt`, 'deep\n');
      const before = t!.facts();

      const a = w.attributes();
      const drive = await a.volume(path.parse(t!.root).root);
      const said = await a.list(t!.at('names'), 1000);
      const top = await a.list(t!.root, 1000);
      const single = await Promise.all(UNUSUAL.map((n) => a.entry(t!.at(`names/${n}`))));
      const deepNow = await a.entry(t!.at(`${LONG}/deep.txt`));
      const bounded = [await a.list(t!.at('names'), UNUSUAL.length - 1), await a.list(t!.at('names'), UNUSUAL.length)];
      a.close();
      claims.ok('drive-answer', drive?.type === 'Fixed', `type ${drive?.type ?? 'no answer'}, file system ${drive?.format ?? 'no answer'}`);
      const folders = new Set(fs.readdirSync(t!.root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name));
      claims.ok('names-agree', Array.isArray(said) && list(said.map((e) => e.name)) === list(UNUSUAL) && list(fs.readdirSync(t!.at('names'))) === list(UNUSUAL) && Array.isArray(top) && list(top.map((e) => e.name)) === list(fs.readdirSync(t!.root)) && top.every((e) => ((e.attributes & 0x10) !== 0) === folders.has(e.name)), `${said?.length ?? 0} of ${UNUSUAL.length} unusual names, ${top?.length ?? 0} names in the project folder`);

      claims.ok('single-answers', Array.isArray(said) && UNUSUAL.every((n, i) => single[i] !== null && single[i] === said.find((e) => e.name === n)?.attributes) && deepNow !== null && (deepNow & 0x10) === 0, `${single.filter((x) => x !== null).length} of ${UNUSUAL.length} unusual names answered one by one; long path ${deepNow === null ? 'not answered' : 'answered'}`);
      claims.ok('listing-bounded', bounded[0] === 'too-many' && bounded[1]?.length === UNUSUAL.length, 'a folder above the allowed number gives no names');

      const r = await look(w, t!.root);
      const want = ['README.md', 'package.json', 'src/orders.ts', 'src/oven/plan.ts', 'src/config.ts', ...UNUSUAL.map((n) => `names/${n}`), `${LONG}/deep.txt`];
      const reasons = ['.env', 'node_modules', '.git', 'logo.png', 'big.txt', 'data/orders.sqlite'].map((p) => r.reason(p) ?? 'none');
      claims.ok('expected-contents', list(r.taken.keys()) === list(want) && reasons.join() === 'credentials,packages,version-control,binary,too-large,database' && r.listed === r.files.length + r.leftOut.length, `${r.files.length} of ${want.length} files taken; reasons ${reasons.join(', ')}`);
      claims.ok('secret-withheld', ![...r.taken.values()].some((x) => x.includes(PLANTED)) && r.files.find((f) => f.path === 'src/config.ts')?.withheld.length === 1, 'one line of the settings file withheld; the value in no text');
      const deep = t!.at(`${LONG}/deep.txt`);
      claims.ok('long-paths', deep.length > 260 && r.taken.get(`${LONG}/deep.txt`) === 'deep\n', `path of ${deep.length} characters`);
      const again = await look(w, t!.root);
      claims.ok('reproducible', r.identity !== null && again.identity === r.identity && again.digest === r.digest, 'same number and same confirmation value');

      const release = w.hold(t!.at('README.md'));
      let held: string | undefined;
      try {
        held = (await look(w, t!.root)).reason('README.md');
      } finally {
        release();
      }
      claims.ok('locked-file', held === 'unreadable' && (await look(w, t!.root)).identity === r.identity, `while held: ${held ?? 'taken'}`);
      claims.ok('source-unchanged', t!.facts() === before, `${t!.files.length} files compared`);
    });
  };

  const special: CaseBody = async ({ base, claims }) => {
    const w = await open(base);
    return withTrees(claims, w, ['p', 'o'], async (t, other) => {
      t!.file('a.txt', 'a\n');
      t!.file('inner/b.txt', 'b\n');
      other!.file('real/secret.txt', 'elsewhere\n');
      // Links stay inside one registered folder of this case: `inner` is linked from the same project.
      t!.folderLink('linked', 'inner');
      t!.file('first.txt', 'two names\n');
      t!.secondName('second.txt', 'first.txt');
      let symlink = true;
      try {
        t!.fileLink('pointer.txt', 'a.txt');
      } catch (e) {
        if (e instanceof HarnessError) throw e;
        symlink = false;
        claims.unseen('symlink-left-out', 'this account may not create symbolic links');
      }
      t!.file('cloud.txt', 'not on this PC\n');
      let marked = w.markOnlineOnly(t!.at('cloud.txt'));
      if (marked) {
        const a = w.attributes();
        marked = (((await a.attributes(t!.at('cloud.txt'))) ?? 0) & ATTRIBUTE_ONLINE_ONLY) !== 0;
        a.close();
      }
      if (!marked) claims.unseen('online-only-left-out', 'Windows did not keep the mark on this file');

      const files = watch(w);
      const r = await look(w, t!.root, files);
      const used = [...files.openedPaths, ...files.listed].map((p) => path.relative(t!.root, p).replaceAll('\\', '/'));
      const never = (n: string): boolean => !used.some((u) => u === n || u.startsWith(`${n}/`));
      claims.ok('junction-left-out', r.reason('linked') === 'link' && never('linked') && r.taken.has('inner/b.txt'), `reason ${r.reason('linked') ?? 'none'}`);
      claims.ok('hard-link-left-out', r.reason('first.txt') === 'hard-link' && r.reason('second.txt') === 'hard-link' && never('first.txt') && never('second.txt'), `reasons ${r.reason('first.txt') ?? 'none'}, ${r.reason('second.txt') ?? 'none'}`);
      if (symlink) claims.ok('symlink-left-out', r.reason('pointer.txt') === 'link' && never('pointer.txt'), `reason ${r.reason('pointer.txt') ?? 'none'}`);
      if (marked) claims.ok('online-only-left-out', r.reason('cloud.txt') === 'online-only' && never('cloud.txt'), `reason ${r.reason('cloud.txt') ?? 'none'}; a mark on a local file, not a real cloud file`);

      t!.file('.git/hooks/note.md', 'never read\n');
      const seen = watch(w);
      const inner = source(w, seen);
      const direct = [await inner.establish(t!.at('.git')), await inner.establish(t!.at('.git/hooks'))];
      inner.close();
      claims.ok('protected-place', direct.every((x) => 'problem' in x && x.problem === 'protected') && seen.listed.length + seen.openedPaths.length === 0, direct.map((x) => ('problem' in x ? x.problem : 'accepted')).join(', '));

      other!.folderLink('way', 'real');
      const io = source(w);
      const place = await io.establish(other!.at('way'));
      io.close();
      claims.ok('junction-as-source', 'problem' in place && place.problem === 'not-plain', 'problem' in place ? place.problem : 'accepted');
    });
  };

  const changes: CaseBody = async ({ base, claims }) => {
    const w = await open(base);
    return withTrees(claims, w, ['p', 'q', 's', 'r'], async (t, q, s, late) => {
      t!.file('a.txt', 'a\n');
      t!.file('busy.txt', 'start\n');
      t!.file('gone.txt', 'soon gone\n');
      let n = 0;
      const files = watch(w, {
        read: (p) => {
          if (p === t!.at('busy.txt')) t!.rewrite('busy.txt', `version ${'x'.repeat(++n)}\n`);
        },
        open: (p) => {
          if (p === t!.at('a.txt') && t!.files.includes('gone.txt')) t!.remove('gone.txt');
        },
      });
      const r = await look(w, t!.root, files);
      claims.ok('file-changing', n > 0 && r.reason('busy.txt') === 'changed' && !r.taken.has('busy.txt'), `rewritten ${n} times; ${r.reason('busy.txt') ?? 'taken'}`);
      claims.ok('file-vanishing', r.reason('gone.txt') === 'changed', r.reason('gone.txt') ?? 'taken');

      q!.file('folder/one.txt', 'one\n');
      q!.file('folder/two.txt', 'two\n');
      q!.file('.git/two.txt', 'from the other place\n');
      let swapped = false;
      const swap = watch(w, {
        open: (p) => {
          if (swapped || !p.startsWith(q!.at('folder'))) return;
          swapped = true;
          q!.remove('folder');
          q!.folderLink('folder', '.git');
        },
      });
      const taken = new Map<string, string>();
      let how = 'finished';
      try {
        await look(w, q!.root, swap, taken);
      } catch (e) {
        if (!(e instanceof InspectionStopped)) throw e;
        how = e.code;
      }
      claims.ok('folder-exchanged', swapped && how === 'source-changed' && ![...taken.values()].some((x) => x.includes('other place')), how);

      // Ordinary when their folder is listed, special before their own turn.
      late!.file('a.txt', 'a\n');
      late!.file('later.txt', 'on this PC at first\n');
      late!.file('other/two.txt', 'behind the link\n');
      late!.file('zone/one.txt', 'one\n');
      let turned = false;
      let marked = false;
      const files2 = watch(w, {
        open: (p) => {
          if (turned || p !== late!.at('a.txt')) return;
          turned = true;
          marked = w.markOnlineOnly(late!.at('later.txt'));
          late!.remove('zone');
          late!.folderLink('zone', 'other');
        },
      });
      const l = await look(w, late!.root, files2);
      claims.ok('folder-linked-late', turned && l.reason('zone') === 'link' && !files2.listed.includes(late!.at('zone')), l.reason('zone') ?? 'entered');
      if (marked) {
        const a = w.attributes();
        marked = (((await a.entry(late!.at('later.txt'))) ?? 0) & ATTRIBUTE_ONLINE_ONLY) !== 0;
        a.close();
      }
      if (marked) claims.ok('marked-late', l.reason('later.txt') === 'online-only' && !files2.openedPaths.includes(late!.at('later.txt')), `reason ${l.reason('later.txt') ?? 'taken'}; a mark on a local file, not a real cloud file`);
      else claims.unseen('marked-late', 'Windows did not keep the mark on this file');

      s!.file('a.txt', 'before\n');
      const b = new Bench(w);
      try {
        await b.start();
        const id = await b.project('Between', s!.root);
        const p = await b.preview(id);
        s!.rewrite('a.txt', 'after\n');
        const code = await b.capture(id, p.digest);
        claims.ok('change-between', code !== 'ready' && (await b.view(id)).snapshots.length === 0, `answer ${code}`);
        await b.run(id, { kind: 'delete-project', confirmName: 'Between' });
      } finally {
        await b.close();
      }
    });
  };

  const storage: CaseBody = async ({ base, claims }) => {
    const w = await open(base);
    return withTrees(claims, w, ['p', 'q'], async (t, q) => {
      bakery(t!);
      q!.file('notes.txt', 'only in the second project: marzipan\n');
      const b = new Bench(w);
      const at = (id: string, file = true): string => path.join(w.use(base.abs('Boardroom')), 'projects', id, ...(file ? ['snapshots.sqlite'] : []));
      try {
        await b.start();
        const kept = [t!.facts(), q!.facts()].join('\n');
        const one = await b.project('Bakery', t!.root);
        claims.ok('storage-private', (await w.inheritsPrivate(at(one, false), 'directory')) && (await w.inheritsPrivate(at(one), 'file')), 'project folder and database read by their own check');
        const code = await b.capture(one, (await b.preview(one)).digest);
        const f = await b.service.file(one, 1, 'src/oven/plan.ts');
        claims.ok('snapshot-stored', f?.text === '// The oven takes 40 loaves.\nexport const OVEN = 40;\n', `answer ${code}, ${(await b.view(one)).snapshots[0]?.files ?? 0} files`);
        const identity = (await b.view(one)).snapshots[0]?.identity;
        await b.restart();
        claims.ok('after-restart', (await b.view(one)).snapshots[0]?.identity === identity && (await b.service.file(one, 1, 'README.md')) !== null, 'same number after a new start');

        const two = await b.project('Second', q!.root);
        await b.capture(two, (await b.preview(two)).digest);
        const text = (id: string, x: string): Promise<number> => b.service.searchText(id, 1, x, false).then((h) => h?.hits.length ?? -1);
        claims.ok('separate-projects', at(one) !== at(two) && !holdsText(at(one), 'marzipan') && holdsText(at(two), 'marzipan') && !holdsText(at(two), 'OVEN') && (await text(one, 'marzipan')) === 0 && (await text(two, 'marzipan')) === 1, 'own files; searched as bytes and through Boardroom');
        claims.ok('source-kept', [t!.facts(), q!.facts()].join('\n') === kept, 'before and after two snapshots');

        t!.rewrite('README.md', '# Bakery planner\n\nNow with cakes.\n');
        t!.file('src/cakes.ts', 'export const CAKES = 3;\n');
        t!.remove('src/orders.ts');
        const p = await b.preview(one);
        await b.capture(one, p.digest);
        const c = p.changes;
        claims.ok('refresh', c !== null && [list(c.names.added), list(c.names.changed), list(c.names.removed)].join(';') === 'src/cakes.ts;README.md;src/orders.ts' && (await b.view(one)).snapshots.find((x) => x.number === 1)?.identity === identity && (await b.service.file(one, 1, 'src/orders.ts')) !== null, `added ${c?.added ?? '-'}, changed ${c?.changed ?? '-'}, removed ${c?.removed ?? '-'}`);

        const x = 'Boardroom\\projects\\not-from-boardroom.txt';
        const made = base.createFile(x, (abs, created) => {
          const fd = fs.openSync(w.use(abs), 'wx');
          try {
            const st = fs.fstatSync(fd, { bigint: true });
            created({ dev: st.dev, ino: st.ino, birth: st.birthtimeNs });
            fs.writeSync(fd, 'invented\n');
          } finally {
            fs.closeSync(fd);
          }
        });
        if (!made.ok) throw new HarnessError(`foreign file: ${made.reason}`);
        await b.restart();
        const seen = b.service.overview().reason?.code ?? 'accepted';
        claims.ok('foreign-entry', seen === 'unknown-entry' && base.unchanged(x) && fs.existsSync(at(one)), `answer ${seen}`);
        const why = base.removeOwn(x, { unlink: (p2) => fs.unlinkSync(w.use(p2)), rmdir: () => undefined });
        if (why !== null) throw new HarnessError(`foreign file: ${why}`);
        await b.restart();

        const d1 = await b.run(one, { kind: 'delete-project', confirmName: 'Bakery' });
        const d2 = await b.run(two, { kind: 'delete-project', confirmName: 'Second' });
        claims.ok('deleted', d1.ok && d2.ok && ![at(one, false), at(two, false)].some((p2) => fs.existsSync(p2)) && b.service.overview().projects.length === 0, 'both project folders are gone');
      } finally {
        await b.close();
      }
    });
  };

  const size: CaseBody = async ({ base, claims }) => {
    const w = await open(base);
    const line = 'An invented line about bread, flour, orders and trays for the oven.\n';
    const fill = (t: Tree, from: number, to: number): void => {
      for (let i = from; i < to; i += 200) t.many(`part-${Math.floor(i / 5000)}/group-${i / 200}`, Array.from({ length: Math.min(200, to - i) }, (_, k): [string, string] => [`file-${i + k}.ts`, `// ${i + k}\n${line.repeat(1 + ((i + k) % 40))}${i + k === to - 1 ? 'the last raisin\n' : ''}`]));
    };
    for (const n of w.kind === 'native' ? [1_000, 20_000] : [1_000, 2_000]) {
      const last = n !== 1_000;
      await withTrees(claims, w, [`s${n}`], async (t) => {
        fill(t!, 0, n);
        const b = new Bench(w, w.kind === 'native' ? undefined : { ...LIMITS, files: 2_000 });
        const times: string[] = [];
        const timed = async <T>(what: string, f: () => Promise<T>): Promise<T> => {
          const at = performance.now();
          const r = await f();
          times.push(`${what} ${seconds(performance.now() - at)}`);
          return r;
        };
        try {
          await b.start();
          const id = await b.project(`Size ${n}`, t!.root);
          const p = await timed('preview', () => b.preview(id));
          const code = await timed('creation', () => b.capture(id, p.digest));
          const files = (await b.view(id)).snapshots[0]?.files ?? 0;
          const again = await timed('refresh preview', () => b.preview(id));
          const hits = await timed('text search', () => b.service.searchText(id, 1, 'the last raisin', true));
          const names = await timed('name search', () => b.service.searchNames(id, 1, `file-${n - 1}.ts`));
          const opened = await timed('open one file', () => b.service.file(id, 1, names?.paths[0] ?? ''));
          if (last) {
            t!.file('one-more.txt', 'x\n');
            const over = await b.preview(id);
            claims.ok('above-limit', over.over === 'files' && over.digest === null, `limit reported: ${over.over ?? 'none'}`);
          }
          const gone = await timed('deletion', () => b.run(id, { kind: 'delete-project', confirmName: `Size ${n}` }));
          claims.ok(last ? 'complete-20000' : 'complete-1000', p.files === n && files === n && again.changes?.changed === 0 && hits?.hits.length === 1 && opened !== null && gone.ok, `${files} of ${n} files stored (${code}), ${(p.textBytes / 1048576).toFixed(1)} MB of text`);
          claims.note(`time for ${n} files: ${times.join(', ')}`);
        } finally {
          await b.close();
        }
      });
    }
    return null;
  };

  /** Works in the session's own output folder, not in a fixture: SQLite makes files there that this suite could not register. They stay there. */
  const update: CaseBody = async ({ claims, runDir }) => {
    const file = path.join(runDir, 'invented.sqlite');
    const six = MIGRATIONS.slice(0, 6);
    const at = '2026-12-29T03:00:00.000Z';
    const old = openDatabase(file, six);
    old.exec("INSERT INTO channels VALUES ('ch_00000001', 'Invented', 't')");
    for (let i = 0; i < 50; i++) store.insertMessage(old, { channel_id: 'ch_00000001', author_kind: 'human', provider: null, text: `Buy or rent? ${i} 🥖`, request_id: `r${i}`, run_id: null, attempt_id: null, simulated: 0, created_at: at });
    const digest = contentDigest(old);
    const messages = JSON.stringify(old.prepare('SELECT * FROM messages ORDER BY rowid').all());
    old.close();
    const copy = copyBeforeUpdate(file, new Date(at));
    const up = openDatabase(file);
    const same = JSON.stringify(up.prepare('SELECT * FROM messages ORDER BY rowid').all()) === messages;
    const form = Number(up.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()!.v);
    up.close();
    claims.ok('update', copy !== null && copy.from === 6 && same && form === MIGRATIONS.length, `form 6 to ${form}, 50 messages compared`);
    const refusal = refusalOf(() => openDatabase(file, six).close());
    claims.ok('older-refuses', refusal === 'SchemaTooNewError', `answer of the older form: ${refusal}`);
    // One try, at once: a connection left open by the refusal shows here on Windows (A-073-01).
    let moved = 'moved at the first try';
    try {
      fs.renameSync(file, `${file}.updated`);
    } catch (e) {
      moved = `not moved: ${(e as NodeJS.ErrnoException).code ?? 'unknown'}`;
    }
    if (claims.ok('file-released', moved === 'moved at the first try', moved) && copy !== null) {
      fs.renameSync(copy.file, file);
      const back = openDatabase(file, six);
      claims.ok('way-back', contentDigest(back) === digest, 'the copy under the old name, every table compared');
      back.close();
    }
    claims.note('The two invented database files of this case stay in the output folder of this session.');
    return null;
  };

  return { 'XP-01': ordinary, 'XP-02': special, 'XP-03': changes, 'XP-04': storage, 'XP-05': size, 'XP-06': update };
}
