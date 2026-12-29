/** PJ-01 to PJ-06 (Assignment 016C): names, first bytes, patterns, settings and secret screening. Pure. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { databaseBytes, decodeText, defaultGroup, ignored, parseIgnoreFile, parsePattern, parseSettings, patternMatches, protectedName, REASONS, specialName } from '../../src/projects/rules.ts';
import { screenText, WITHHELD_LINE } from '../../src/projects/screening.ts';
import { PLANTED } from './support.ts';

test('PJ-01 credentials, keys, history and databases are recognized by name, whatever the case', () => {
  const file = (n: string): string | null => protectedName(n, 'file');
  for (const n of ['.env', '.ENV', '.env.local', '.env.production', 'prod.env', '.npmrc', '.netrc', 'credentials.json', 'Secrets.yaml', 'auth.json', 'terraform.tfstate', 'x.tfstate.backup', 'prod.tfvars', 'client_secret_123.json', 'local.settings.json']) assert.equal(file(n), 'credentials', n);
  for (const n of ['server.pem', 'server.KEY', 'id_rsa', 'id_ed25519.pub', 'store.p12', 'cert.pfx', 'x.kdb.jks']) assert.equal(file(n), 'key', n);
  for (const n of ['app.sqlite', 'APP.DB', 'a.sqlite3', 'a.db-wal', 'a.sqlite-journal', 'x.mdb', 'site.bak', 'full.dump', 'all.sql.gz']) assert.equal(file(n), 'database', n);
  for (const n of ['.git', '.GIT', '.svn', '.hg']) assert.equal(protectedName(n, 'dir'), 'version-control', n);
  assert.equal(file('.git'), 'version-control', 'the file of a worktree');
  for (const n of ['.ssh', '.aws', '.claude']) assert.equal(protectedName(n, 'dir'), 'credentials', n);
  for (const n of ['.env.example', '.env.sample', 'environment.ts', 'keyboard.ts', 'database.ts', 'schema.sql', 'README.md', 'tokens.css', 'secretary.ts']) assert.equal(file(n), null, n);
  assert.equal(protectedName('data', 'dir'), null);
  assert.equal(defaultGroup('node_modules', 'dir'), 'packages');
  assert.equal(defaultGroup('dist', 'dir'), 'build');
  assert.equal(defaultGroup('dist', 'file'), null);
  assert.equal(defaultGroup('Cargo.lock', 'file'), 'lock-file');
});

test('PJ-02 databases are recognized by their first bytes, and text by its coding', () => {
  const b = (s: string): Uint8Array => Buffer.from(s, 'latin1');
  for (const s of ['SQLite format 3\0x', 'PGDMP\x01', 'REDIS0011x', '\0\x01\0\0Standard Jet DB', '-- MySQL dump 10.13\n', '--\n-- PostgreSQL database dump\n--\n']) assert.equal(databaseBytes(b(s)), true, JSON.stringify(s));
  assert.equal(databaseBytes(b('CREATE TABLE bread (id INTEGER);\n')), false);
  assert.deepEqual(decodeText(Buffer.from('Größe\n')), { text: 'Größe\n' });
  assert.deepEqual(decodeText(b('Gr\xf6\xdfe\n')), { reason: 'encoding' });
  assert.deepEqual(decodeText(b('\xff\xfeB\0r\0')), { reason: 'encoding' });
  assert.deepEqual(decodeText(b('a\0b')), { reason: 'binary' });
  assert.deepEqual(decodeText(b('\x01\x02\x03\xff\x04')), { reason: 'binary' });
  assert.deepEqual(decodeText(new Uint8Array(0)), { text: '' });
});

test('PJ-03 names that Windows treats specially or that would deceive the reader are not taken', () => {
  for (const n of ['CON', 'nul.txt', 'com1', 'LPT9.log', 'a:b', 'end.', 'end ', 'x\u0007', 'evil\u202etxt.exe', 'zero\u200bwidth', 'a\\b', 'half\ud800', '']) assert.equal(specialName(n), true, JSON.stringify(n));
  for (const n of ['console.ts', 'bäcker.md', '日本.md', '.gitignore', 'a b (1).txt', 'nullable.ts']) assert.equal(specialName(n), false, n);
});

test('PJ-04 patterns work as in .gitignore, and time does not explode', () => {
  const hit = (p: string, path: string, kind: 'dir' | 'file' = 'file'): boolean => patternMatches(parsePattern(p)!, path.split('/'), kind);
  const yes: [string, string, ('dir' | 'file')?][] = [['*.log', 'a/b/x.log'], ['notes/', 'notes', 'dir'], ['notes/', 'a/notes', 'dir'], ['/todo.md', 'todo.md'], ['docs/*.md', 'docs/a.md'], ['docs/**', 'docs/a/b.md'], ['**/tmp', 'a/b/tmp'], ['a/**/z', 'a/z'], ['a/**/z', 'a/b/c/z'], ['x[0-9].txt', 'x7.txt'], ['x[!0-9].txt', 'xa.txt'], ['REPORT.md', 'report.MD'], ['wh?t', 'what'], ['\\#x', '#x']];
  for (const [p, x, k] of yes) assert.equal(hit(p, x, k), true, `${p} ~ ${x}`);
  const no: [string, string, ('dir' | 'file')?][] = [['notes/', 'notes', 'file'], ['/todo.md', 'a/todo.md'], ['docs/*.md', 'docs/a/b.md'], ['*.log', 'x.logs'], ['docs/**', 'docs', 'dir'], ['x[!0-9].txt', 'x7.txt']];
  for (const [p, x, k] of no) assert.equal(hit(p, x, k), false, `${p} !~ ${x}`);
  assert.equal(parsePattern('# comment'), null);
  assert.equal(parsePattern('   '), null);
  const f = [parseIgnoreFile('*.log\n!keep.log\n', 0), parseIgnoreFile('keep.log\n', 1)];
  assert.equal(ignored(f.slice(0, 1), ['a', 'keep.log'], 'file'), false);
  assert.equal(ignored(f, ['a', 'keep.log'], 'file'), true, 'the deeper file decides last');
  const t = performance.now();
  hit(`${'*a'.repeat(60)}b`, 'a'.repeat(250));
  hit(`${'**/a/'.repeat(15)}b`, `${'a/'.repeat(60)}c`);
  assert.ok(performance.now() - t < 200);
});

test('PJ-05 settings: only known groups, and an own entry can only leave more out', () => {
  assert.deepEqual(parseSettings(['build', 'packages'], [' docs/old/ ', 'docs\\old/', '*.csv', '']), { settings: { include: ['packages', 'build'], patterns: ['*.csv', 'docs/old/'] } });
  for (const g of [['credentials'], ['version-control'], ['database'], ['build', 'build'], 'build']) assert.ok('problem' in parseSettings(g, []), JSON.stringify(g));
  for (const p of [['!.env'], ['../other'], ['C:\\x'], ['a\nb'], ['x'.repeat(201)], [7], new Array(101).fill('a')]) assert.ok('problem' in parseSettings([], p), JSON.stringify(p).slice(0, 40));
  assert.equal(Object.values(REASONS).every(([, text]) => text.length > 10), true);
});

test('PJ-06 lines that look like secrets are withheld as a whole; ordinary code stays', () => {
  const secret = [
    `const t = "${PLANTED.token}";`, 'aws = AKIAIOSFODNN7EXAMPLE', `password: "${PLANTED.password}"`, `DB_PASSWORD=${PLANTED.password}`, "define('DB_PASSWORD', 'brot-und-salz-9');", '"apiKey": "9f8e7d6c5b4a"',
    'postgres://baker:oven42@db.example/orders', 'Authorization: Bearer abc123def456ghi789', 'Server=db;User Id=sa;Password=Br0t!x;', 'key = "Xa9/kLm2Pq7Rt5Vw8Yz1Bc4De6Fg3Hj0Kn+Ls"', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc', 'sk-ant-api03-abcdefghijklmnopqrstuv', 'client_secret: Zk4-pQ9!',
  ];
  for (const s of secret) assert.equal(screenText(`a\n${s}\nb`).text, `a\n${WITHHELD_LINE}\nb`, s);
  const ordinary = [
    'const password = readPassword();', 'password: string;', 'token: Token | null,', 'if (password === undefined) return;', "label: 'Password'", "placeholder: 'Enter your password'", 'DATABASE_PASSWORD=', 'password=${DB_PASSWORD}', 'const secret = process.env.SECRET;',
    'sha256: 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', 'id: 3fa85f64-5717-4562-b3fc-2c963f66afa6', 'https://example.org/path:8080/user@home', 'export class ConversationCoordinatorWithAutomaticCouncilApproval {', "import { a } from '../../src/projects/snapshot-store/with/a/long/path.ts';", 'The token is used once.',
  ];
  for (const s of ordinary) assert.deepEqual(screenText(s).withheld, [], s);

  const pem = `x\r\n-----BEGIN RSA PRIVATE KEY-----\r\n${PLANTED.key}\r\n-----END RSA PRIVATE KEY-----\r\ny\r\n`;
  const r = screenText(pem);
  assert.equal(r.text, `x\r\n${`${WITHHELD_LINE}\r\n`.repeat(3)}y\r\n`);
  assert.deepEqual([r.lines, r.withheld.map((w) => [w.line, w.kind])], [5, [[2, 'private-key'], [3, 'private-key'], [4, 'private-key']]]);
  // An open key block withholds the rest instead of guessing its end.
  assert.equal(screenText(`-----BEGIN PRIVATE KEY-----\n${PLANTED.key}\nabc`).withheld.length, 3);
  assert.equal(screenText(r.text).text, r.text, 'screening twice changes nothing more');
  // Very long lines are looked at completely and quickly.
  const t = performance.now();
  assert.equal(screenText(`${'a b '.repeat(200_000)}${PLANTED.token}`).withheld.length, 1);
  assert.equal(screenText('password '.repeat(100_000)).withheld.length, 0);
  assert.equal(screenText('a'.repeat(1_000_000)).withheld.length, 0);
  assert.ok(performance.now() - t < 5000, String(performance.now() - t));
});
