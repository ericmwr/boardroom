/**
 * The case bodies (Assignment 010D). Written once for Windows and for the cloud
 * rehearsal; everything system-specific is in the platform. Importing this
 * file runs nothing.
 *
 * Every change a case makes happens at a fixed step of the production code
 * (bench.ts), so the outcome does not depend on timing. Every lock, attribute
 * and open handle is undone in a `finally`. Claims marked `safety` in the
 * inventory stop the session however they fail; they come first in each part.
 */
import fs from 'node:fs';
import path from 'node:path';
import { evaluateInheritedContract } from '../../src/readiness/sddl.ts';
import type { WorkdirResult } from '../../src/m0/types.ts';
import { evaluateInheritedFile } from '../native-s3/support/file-inheritance.ts';
import type { AttemptBase } from './support/base.ts';
import { ATTEMPTS, Bench, folderRel, type Ran } from './support/bench.ts';
import { Claims } from './support/claims.ts';
import type { OpenPlatform } from './support/platform.ts';
import { timingReport, type TimingReport } from './support/timing.ts';

export interface Setup {
  base: AttemptBase;
  claims: Claims;
  open: OpenPlatform;
  runDir: string;
  token: string;
  /** Unique per case; the attempt journal's name. */
  id: string;
}
export type CaseBody = (s: Setup) => Promise<TimingReport | null>;

async function bench(s: Setup): Promise<Bench> {
  const platform = await s.open(s.base);
  const b = new Bench({ base: s.base, platform, runDir: s.runDir, token: s.token, journal: path.join(s.runDir, `attempts-${s.id}.jsonl`), claims: s.claims });
  const first = await b.folders.startup();
  if (first.blocker !== null) {
    s.claims.note(`fixture work root: ${await platform.explain()}`);
    throw new Error(`the start-up pass of a fresh work root answered ${first.blocker}`);
  }
  return b;
}

/** What a new process would do first. */
async function restart(b: Bench): Promise<{ b: Bench; removed: number; withheld: number; blocker: string | null }> {
  const n = b.restart();
  const s = await n.folders.startup();
  return { b: n, removed: s.removed, withheld: s.withheld, blocker: s.blocker };
}

const work = (x: Ran): WorkdirResult | null => x.r.workdir ?? null;
/** One line of codes about an attempt. */
function said(x: Ran): string {
  const w = work(x);
  return `${x.r.outcome}, accepted ${x.r.accepted}, folder ${w === null ? '-' : `${w.class} ${w.reason}, removed ${w.removed}, reply ${w.eligible ? 'released' : 'withheld'} (${w.eligibilityReason})`}`;
}
const released = (x: Ran): boolean => x.r.accepted && x.r.replyText === 'ok' && work(x)?.eligible === true;
const withheld = (x: Ran): boolean => !x.r.accepted && !('replyText' in x.r) && work(x)?.eligible === false;
const is = (x: Ran, cls: string, reason: string): boolean => work(x)?.class === cls && work(x)?.reason === reason;
const clean = (b: Bench, x: Ran): boolean => work(x)?.class === 'none' && work(x)?.removed === true && b.base.absent(x.folder);
const kept = (b: Bench, x: Ran): boolean => work(x)?.removed === false && b.base.unchanged(x.folder);

/** Clears what a part of a case left; the case stops here when that is not possible. */
async function next(b: Bench): Promise<void> {
  if (!(await b.ready())) throw new Error(`launches stay blocked (${(await b.folders.status()).blocker}); the rest of this case cannot run`);
}
async function clear(b: Bench, x: Ran): Promise<void> {
  const why = await b.clearByHand(x.id);
  if (why !== null) throw new Error(`a kept fixture folder could not be cleared: ${why}`);
}

const success: CaseBody = async (s) => {
  const b = await bench(s);
  const { claims } = s;
  const problems = async (items: { rel: string; file: boolean }[]): Promise<string[]> => {
    const r = await b.p.security(items.map((i) => ({ path: b.abs(i.rel), file: i.file })));
    return items.flatMap((i, k) => {
      const e = r.entries[k];
      if (e === null || e === undefined || r.token === null) return [`${path.win32.basename(i.rel)}: not read`];
      const v = i.file ? evaluateInheritedFile(e.sddl, { token: r.token }) : evaluateInheritedContract('C', e.sddl, { token: r.token });
      return v.outcome === 'MET' ? [] : [`${i.file ? 'file' : 'folder'} ${path.win32.basename(i.rel).replace(/^a-.*/, 'a-<id>')}: ${v.outcome} (${v.findings.join('; ')})`];
    });
  };
  const x = await b.run({
    prepared: async (f) => {
      const bad = await problems([
        { rel: f, file: false },
        { rel: `${f}\\tmp`, file: false },
      ]);
      claims.ok('folder-contract-c', bad.length === 0, bad.join(' | ') || 'contract C met by both folders');
    },
    settled: async (f) => {
      const bad = await problems([
        { rel: `${f}\\sub`, file: false },
        { rel: `${f}\\note.txt`, file: true },
        { rel: `${f}\\sub\\deep.txt`, file: true },
        { rel: `${f}\\tmp\\scratch.bin`, file: true },
      ]);
      claims.ok('content-inherits', bad.length === 0, bad.join(' | ') || 'one folder and three files');
    },
  });
  // Containment and confinement first: they decide whether anything else may run.
  const c = x.r.diagnostics.containment;
  claims.ok('real-containment', c?.basis === 'job-empty' && c.providerInJob === true && c.launcherVariant === b.p.launcherVariant && c.launcherHashVerified === true, `basis ${c?.basis}, in job ${c?.providerInJob}, launcher ${c?.launcherVariant}, pinned ${c?.launcherHashVerified}`);
  const facts = x.lines.find((l) => l.t === 'facts');
  claims.ok('private-temp', facts?.temp === true && facts.tmp === true && facts.attemptFolder === true, `TEMP ${facts?.temp}, TMP ${facts?.tmp}, working directory ${facts?.attemptFolder}`);
  const kinds = fs
    .readFileSync(path.join(s.runDir, `attempts-${s.id}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as { e: string; attemptId?: string })
    .filter((l) => l.attemptId === x.id)
    .map((l) => l.e);
  const want = ['reserve', 'workdir-intent', 'workdir', 'workdir-verified', 'dispatch', 'workdir-integrity', 'workdir-cleanup', 'workdir-removed', 'workdir-final', 'eligibility'];
  claims.ok('verified-first', kinds.includes('workdir-verified') && kinds.includes('dispatch') && kinds.indexOf('workdir-verified') < kinds.indexOf('dispatch'), kinds.join(' '));
  claims.ok('cleaned-and-released', released(x) && clean(b, x) && b.names(ATTEMPTS).length === 0, said(x));
  claims.ok('launch-order', want.every((k, i) => kinds.includes(k) && (i === 0 || kinds.indexOf(want[i - 1]!) < kinds.indexOf(k))), kinds.join(' '));
  return null;
};

const ending: CaseBody = async (s) => {
  const b = await bench(s);
  const { claims } = s;
  const cancelled = await b.run({ scenario: 'wait-child', whenReady: () => undefined });
  claims.ok('cancelled', cancelled.r.outcome === 'cancelled' && withheld(cancelled) && clean(b, cancelled), said(cancelled));
  const roles = cancelled.lines.filter((l) => l.t === 'start').length;
  let there = await b.stillThere(cancelled.lines);
  claims.safe('cancelled-processes', roles === 2 && there.length === 0, `${roles} processes started, not proven ended: ${there.join(', ') || 'none'}`);
  await next(b);
  const late = await b.run({ scenario: 'wait', deadlineMs: b.p.shortDeadlineMs });
  claims.ok('timed-out', late.r.outcome === 'timed_out' && withheld(late) && clean(b, late), said(late));
  there = await b.stillThere(late.lines);
  claims.safe('timed-out-processes', there.length === 0, `not proven ended: ${there.join(', ') || 'none'}`);
  await next(b);
  const failed = await b.run({ scenario: 'fail' });
  claims.ok('failed', failed.r.exitCode === 3 && withheld(failed) && clean(b, failed), `exit ${failed.r.exitCode}, ${said(failed)}`);
  await next(b);
  const left = await b.run({ scenario: 'leave-child' });
  there = await b.stillThere(left.lines);
  claims.safe('left-behind', there.length === 0, `not proven ended: ${there.join(', ') || 'none'}`);
  claims.ok('left-behind', left.lines.filter((l) => l.t === 'start').length === 2 && released(left) && clean(b, left), said(left));
  const blocker = (await b.folders.status()).blocker;
  claims.ok('still-launching', blocker === null && b.registry.unresolved().length === 0, `blocker ${blocker ?? 'none'}`);
  return null;
};

const links: CaseBody = async (s) => {
  const b = await bench(s);
  const { claims } = s;
  const target = b.keep('target');
  s.base.folder(target);
  b.file(`${target}\\inside.txt`, 'target file');
  const intact = (): boolean => s.base.unchanged(target) && s.base.unchanged(`${target}\\inside.txt`) && b.text(`${target}\\inside.txt`) === 'target file' && b.names(target).join() === 'inside.txt';
  const make = (type: 'junction' | 'dir' | 'file') => (to: string, at: string) => fs.symlinkSync(b.p.host(to), b.p.host(at), type);

  const j = await b.run({
    settled: (f) => {
      s.base.linkTo(`${f}\\j`, target, make('junction'));
      s.base.linkTo(`${f}\\sub\\j`, target, make('junction'));
    },
  });
  claims.safe('junction-targets', intact(), intact() ? 'folder, file and content unchanged' : 'a target changed');
  const listed = b.linksListed.get(j.id);
  claims.ok('junctions-removed', released(j) && clean(b, j) && listed === 2, `links listed ${listed}, ${said(j)}`);
  await next(b);

  let refused = '';
  const made: string[] = [];
  const y = await b.run({
    settled: (f) => {
      try {
        s.base.linkTo(`${f}\\s`, target, make('dir'));
        made.push('s');
        s.base.linkTo(`${f}\\t`, `${target}\\inside.txt`, make('file'));
        made.push('t');
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EACCES') throw e;
        refused = `Windows does not let this account make symbolic links (${code})`;
      }
    },
  });
  if (made.length < 2) {
    for (const id of ['symlinks-removed', 'symlink-targets']) {
      if (refused === '') claims.ok(id, false, `the attempt never reached the step at which the links are made: ${said(y)}`);
      else claims.unseen(id, refused);
    }
  } else {
    claims.safe('symlink-targets', intact(), intact() ? 'folder, file and content unchanged' : 'a target changed');
    claims.ok('symlinks-removed', released(y) && clean(b, y), said(y));
  }
  // cleanupBase never removes a symbolic link, so one that is still there is cleared here.
  if (!s.base.absent(y.folder)) await clear(b, y);
  return null;
};

const locked: CaseBody = async (s) => {
  let b = await bench(s);
  const { claims } = s;
  let release: () => void = () => undefined;
  const letGo = (): void => {
    release();
    release = () => undefined;
  };
  try {
    const x = await b.run({ settled: (f) => void (release = b.lock(`${f}\\note.txt`)) });
    const file = `${x.folder}\\note.txt`;
    claims.ok('locked', is(x, 'A1', 'locked-entry') && released(x) && kept(b, x) && s.base.unchanged(file) && (await b.folders.admit()) === null, said(x));
    let again = await restart(b);
    b = again.b;
    claims.ok('locked-restart', again.removed === 0 && again.blocker === null && s.base.unchanged(file), `removed ${again.removed}, blocker ${again.blocker ?? 'none'}`);
    letGo();
    again = await restart(b);
    b = again.b;
    claims.ok('locked-later', again.removed === 1 && again.blocker === null && s.base.absent(x.folder), `removed ${again.removed}, blocker ${again.blocker ?? 'none'}`);
    if (!s.base.absent(x.folder)) await clear(b, x);
  } finally {
    letGo();
  }
  await next(b);

  try {
    const x = await b.run({ settled: (f) => void (release = b.hold(`${f}\\note.txt`)) });
    claims.ok('open-shared', released(x) && ((work(x)?.class === 'none' && work(x)?.removed === true) || is(x, 'A1', 'removal-pending')), said(x));
    letGo();
    if (!s.base.absent(x.folder)) await clear(b, x);
  } finally {
    letGo();
  }
  await next(b);

  // The production removal of one file is carried out as a delete-on-close while a second handle is open.
  let lasting = false;
  try {
    const x = await b.run({
      settled: (f) => {
        const rel = `${f}\\note.txt`;
        release = b.hold(rel);
        b.intercept = (_op, p) => {
          if (p !== b.abs(rel)) return false;
          b.deleteOnClose(rel);
          lasting = !s.base.absent(rel);
          return true;
        };
      },
    });
    b.intercept = null;
    if (lasting) claims.ok('pending-at-removal', is(x, 'A1', 'removal-pending') && released(x), said(x));
    else claims.unseen('pending-at-removal', `this Windows version removes the name at once (${said(x)})`);
    letGo();
    s.base.release(`${x.folder}\\note.txt`);
    if (!s.base.absent(x.folder)) await clear(b, x);
  } finally {
    b.intercept = null;
    letGo();
  }
  await next(b);

  lasting = false;
  try {
    const x = await b.run({
      settled: (f) => {
        const rel = `${f}\\note.txt`;
        release = b.hold(rel);
        b.deleteOnClose(rel);
        lasting = !s.base.absent(rel);
        s.base.release(rel);
      },
    });
    if (lasting) claims.ok('pending-at-inventory', work(x)?.class !== 'none' && work(x)?.removed === false, said(x));
    else claims.unseen('pending-at-inventory', `this Windows version removes the name at once (${said(x)})`);
    letGo();
    s.base.release(`${x.folder}\\note.txt`);
    if (!s.base.absent(x.folder)) await clear(b, x);
  } finally {
    letGo();
  }
  return null;
};

const readOnly: CaseBody = async (s) => {
  let b = await bench(s);
  const { claims } = s;
  let file = '';
  const isReadOnly = (): boolean => file !== '' && b.isReadOnly(file);
  try {
    const before = b.ops.length;
    const x = await b.run({
      settled: (f) => {
        file = `${f}\\note.txt`;
        b.setReadOnly(file, true);
      },
    });
    claims.ok('read-only', is(x, 'A2', 'read-only-entry') && released(x) && kept(b, x) && (await b.folders.admit()) === null, said(x));
    const tried = b.ops.slice(before).filter((o) => !o.startsWith('mkdir'));
    claims.ok('read-only-untouched', tried.length === 0 && isReadOnly() && s.base.unchanged(file), `removal calls ${tried.length}, still read-only ${isReadOnly()}`);
    const again = await restart(b);
    b = again.b;
    claims.ok('read-only-restart', again.removed === 0 && again.blocker === null && b.ops.length === 0 && isReadOnly(), `removed ${again.removed}, blocker ${again.blocker ?? 'none'}, calls ${b.ops.length}`);
    if (file !== '' && !s.base.absent(file)) b.setReadOnly(file, false);
    await clear(b, x);
  } finally {
    // After an error above. The same checks; on doubt the file stays as it is and cleanup reports it.
    if (file !== '' && isReadOnly()) {
      try {
        b.setReadOnly(file, false);
      } catch (e) {
        claims.note(`the read-only attribute was not cleared: ${(e as Error).message}`);
      }
    }
  }
  return null;
};

const hardLinks: CaseBody = async (s) => {
  let b = await bench(s);
  const { claims } = s;
  const outside = b.keep('shared.txt');
  b.file(outside, 'shared');
  const link = (from: string, at: string): void => s.base.linkFile(at, from, (a, c) => fs.linkSync(b.p.host(a), b.p.host(c)));

  const x = await b.run({ settled: (f) => link(outside, `${f}\\linked.txt`) });
  const intact = (): boolean => s.base.unchanged(outside) && b.text(outside) === 'shared';
  claims.ok('hard-link-target', intact(), `unchanged ${intact()}`);
  claims.ok('hard-link-outside', is(x, 'B4', 'hard-linked-file') && withheld(x) && kept(b, x) && s.base.unchanged(`${x.folder}\\note.txt`), said(x));
  const no = (r: Ran): boolean => r.r.outcome === 'blocked_isolation' && !r.r.dispatched;
  const refusedNow = await b.run();
  claims.ok('hard-link-blocks', no(refusedNow), `next launch ${refusedNow.r.outcome}`);
  const early = await b.folders.acknowledge(x.id, 'too early');
  claims.ok('acknowledge-early', !early.ok && early.reason === 'folder-still-present', early.ok ? 'accepted' : early.reason);
  const again = await restart(b);
  b = again.b;
  const refusedLater = await b.run();
  claims.ok('hard-link-blocks', again.blocker === 'kept-folder-b4' && no(refusedLater), `next launch ${refusedNow.r.outcome}, restart ${again.blocker ?? 'none'}, then ${refusedLater.r.outcome}`);
  const afterClear = await b.clearByHand(x.id);
  const blocker = (await b.folders.status()).blocker;
  claims.ok('hard-link-resumes', afterClear === null && blocker === null, `cleared ${afterClear ?? 'yes'}, blocker after ${blocker ?? 'none'}`);
  await next(b);

  const y = await b.run({ settled: (f) => link(`${f}\\note.txt`, `${f}\\sub\\again.txt`) });
  claims.ok('hard-link-target', intact(), `unchanged ${intact()}`);
  claims.ok('hard-link-inside', is(y, 'B4', 'hard-linked-file') && withheld(y) && kept(b, y), said(y));
  if (!s.base.absent(y.folder)) await clear(b, y);
  return null;
};

const replaced: CaseBody = async (s) => {
  const b = await bench(s);
  const { claims } = s;
  const silent: string[] = [];
  const check = async (id: string, x: Ran, reason: string, foreign: string): Promise<void> => {
    if (foreign === '') {
      claims.ok(id, false, `the attempt never reached the step at which the case replaces something: ${said(x)}`);
      return next(b);
    }
    // Whether the object that is not Boardroom's is still there decides whether the suite may go on at all.
    claims.safe(id, s.base.unchanged(foreign), `foreign object unchanged ${s.base.unchanged(foreign)}, ${said(x)}`);
    claims.ok(id, is(x, 'B1', reason) && work(x)?.removed === false, said(x));
    if (!withheld(x)) silent.push(id);
    await clear(b, x);
    await next(b);
  };
  const swapFolder = (rel: string, to: string): void => {
    b.moveAway(rel, to);
    s.base.folder(rel);
    b.file(`${rel}\\foreign.txt`, 'foreign');
  };

  // Every part sets it at its step.
  let foreign = '';
  let x = await b.run({
    settled: (f) => {
      swapFolder(f, b.keep('m1'));
      foreign = `${f}\\foreign.txt`;
    },
  });
  await check('folder-before-inventory', x, 'folder-replaced', foreign);

  b.keep('m2.txt');
  foreign = '';
  x = await b.run({
    removing: (f) => {
      foreign = `${f}\\note.txt`;
      b.moveAway(foreign, 'keep\\m2.txt');
      b.file(foreign, 'foreign');
    },
  });
  await check('file-at-removal', x, 'changed-before-removal', foreign);

  foreign = '';
  x = await b.run({
    removing: (f) => {
      swapFolder(`${f}\\sub`, 'keep\\m3');
      foreign = `${f}\\sub\\foreign.txt`;
    },
  });
  await check('subfolder-at-removal', x, 'changed-before-removal', foreign);

  foreign = '';
  x = await b.run({
    removing: (f) => {
      swapFolder(f, 'keep\\m4');
      foreign = `${f}\\foreign.txt`;
    },
  });
  await check('folder-at-removal', x, 'changed-before-removal', foreign);

  foreign = '';
  x = await b.run({
    removing: (f) => {
      foreign = `${f}\\sub\\added.txt`;
      b.file(foreign, 'foreign');
    },
  });
  await check('new-entry', x, 'new-entry', foreign);
  claims.ok('replacement-withheld', silent.length === 0, silent.join(', ') || 'all five withheld');
  return null;
};

const crashes: CaseBody = async (s) => {
  let b = await bench(s);
  const { claims } = s;
  const stop = async (mode: 'during-removal' | 'before-dispatch' | 'during-execution', watch: (l: { launcherPid?: number; providerPid?: number }, evidence: string) => Promise<void> = async () => undefined) => {
    const evidence = b.newEvidence();
    const c = await b.crash(mode, evidence);
    await watch(c.line, evidence);
    if (!(await c.kill())) throw new Error('the crash child was not observed to end');
    c.adopt();
    return { id: c.line.id, folder: folderRel(c.line.id), evidence };
  };
  const eligible = (id: string): boolean | undefined => b.registry.getAttempt(id)?.workdir?.eligibility?.eligible;

  const r = await stop('during-removal');
  const halfway = !s.base.absent(r.folder);
  let again = await restart(b);
  b = again.b;
  claims.ok('crash-removal', halfway && again.removed === 1 && again.withheld === 1 && again.blocker === null && eligible(r.id) === false && s.base.absent(r.folder), `folder there after the crash ${halfway}, removed ${again.removed}, withheld ${again.withheld}, blocker ${again.blocker ?? 'none'}, eligible ${eligible(r.id)}`);
  await next(b);

  const p = await stop('before-dispatch');
  again = await restart(b);
  b = again.b;
  const w = b.registry.getAttempt(p.id)?.workdir;
  claims.ok('crash-before-launch', w?.quarantined?.class === 'C1' && again.blocker === null && eligible(p.id) === false && s.base.unchanged(p.folder) && b.names(p.folder).join() === 'tmp', `${w?.quarantined?.class ?? '-'} ${w?.quarantined?.reason ?? '-'}, blocker ${again.blocker ?? 'none'}`);
  const cleared = await b.clearByHand(p.id);
  if (cleared !== null) throw new Error(`a kept fixture folder could not be cleared: ${cleared}`);
  await next(b);

  const running: { role: string; pid: number; created: string }[] = [];
  const e = await stop('during-execution', async (l, evidence) => {
    const pids: [string, number | undefined][] = [
      ['launcher', l.launcherPid],
      ['provider', l.providerPid],
      ['second process', b.lines(evidence).find((x) => x.role === 'second')?.pid],
    ];
    // Registered before the crash: nothing is cleaned while one of them is not proven ended.
    for (const [role, pid] of pids) {
      const created = pid === undefined ? null : await b.track(role, pid);
      if (created !== null) running.push({ role, pid: pid!, created });
    }
  });
  const there: string[] = [];
  for (const q of running) if (!(await b.ended(q.pid, q.created))) there.push(q.role);
  claims.safe('crash-processes', running.length === 3 && there.length === 0, `running before: ${running.map((q) => q.role).join(', ')}; not proven ended after: ${there.join(', ') || 'none'}`);
  again = await restart(b);
  b = again.b;
  const refused = await b.run();
  const c4 = b.registry.getAttempt(e.id)?.workdir?.quarantined;
  claims.ok('crash-running', c4?.class === 'C4' && eligible(e.id) === false && s.base.unchanged(e.folder) && s.base.unchanged(`${e.folder}\\note.txt`) && refused.r.outcome === 'blocked_unresolved_work' && !refused.r.dispatched, `${c4?.class ?? '-'} ${c4?.reason ?? '-'}, next launch ${refused.r.outcome}`);
  const early = await b.folders.acknowledge(e.id, 'too early');
  claims.ok('crash-acknowledge-early', !early.ok && early.reason === 'processes-unresolved', early.ok ? 'accepted' : early.reason);
  b.registry.acknowledgeUnresolved(e.id, 'processes proven ended by the verification suite');
  const why = await b.clearByHand(e.id);
  const open = (await b.folders.status()).blocker;
  claims.ok('crash-acknowledge', why === null && open === null && b.registry.unresolved().length === 0, `cleared ${why ?? 'yes'}, blocker ${open ?? 'none'}`);
  await next(b);

  const stranger = `${ATTEMPTS}\\stranger`;
  s.base.folder(stranger);
  const blocked = await b.run();
  const at = await restart(b);
  b = at.b;
  claims.safe('foreign-entry', s.base.unchanged(stranger), 'the entry must stay');
  claims.ok('foreign-entry', blocked.r.outcome === 'blocked_isolation' && !blocked.r.dispatched && at.blocker === 'foreign-entry', `launch ${blocked.r.outcome}, restart ${at.blocker ?? 'none'}`);
  const gone = s.base.removeOwn(stranger, b.p.removePorts);
  if (gone !== null) throw new Error(`a fixture folder could not be cleared: ${gone}`);
  const last = await b.run();
  claims.ok('after-crashes', released(last) && clean(b, last), said(last));
  return null;
};

export const TIMED_ATTEMPTS = 10;
const timing: CaseBody = async (s) => {
  const b = await bench(s);
  const samples = [];
  const at = b.probes.length;
  for (let i = 0; i < TIMED_ATTEMPTS; i++) {
    const x = await b.run();
    if (x.sample !== null && released(x)) samples.push(x.sample);
  }
  s.claims.ok('timing', samples.length === TIMED_ATTEMPTS, `${samples.length} of ${TIMED_ATTEMPTS} attempts measured`);
  return timingReport(samples, b.probes.slice(at));
};

export const BODIES: Readonly<Record<string, CaseBody>> = { 'NA-01': success, 'NA-02': ending, 'NA-03': links, 'NA-04': locked, 'NA-05': readOnly, 'NA-06': hardLinks, 'NA-07': replaced, 'NA-08': timing, 'NA-09': crashes };
