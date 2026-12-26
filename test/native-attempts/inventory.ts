/**
 * What the attempt verification suite claims (Assignment 010D). A case may
 * decide only claims listed here, and every claim must be decided. `area` is
 * the open point of section 5 of the 010B record (0: general behaviour named in
 * the assignment). Importing this file runs nothing.
 */
import type { ClaimDef } from './support/claims.ts';

export const AREAS: Readonly<Record<number, string>> = {
  0: 'Cleanup, cancellation, timeout, eligibility, restart, rejection of unresolved attempts',
  1: 'Inherited permissions and contract C',
  2: 'Links and junctions',
  3: 'Locked, delete-pending and read-only files',
  4: 'Hard links',
  5: 'Replacement during cleanup',
  6: 'Crashes with the real launcher',
  7: 'Timing',
};

export interface CaseDef {
  id: string;
  title: string;
  claims: readonly ClaimDef[];
}
/** A foundational claim: any failure stops the session (A-049-01). */
const s = (id: string, area: number, text: string, optional = false): ClaimDef => ({ ...c(id, area, text, optional), safety: true });
const c = (id: string, area: number, text: string, optional = false): ClaimDef => ({ id, area, text, ...(optional ? { optional: true as const } : {}) });

export const CASES: readonly CaseDef[] = [
  {
    id: 'NA-01',
    title: 'A successful attempt: inherited permissions, private TEMP, cleanup and release of the reply',
    claims: [
      s('folder-contract-c', 1, 'the attempt folder and its tmp inherit exactly the private permissions (contract C, read independently of the production check)'),
      s('content-inherits', 1, 'files and folders the provider makes inherit the same permissions'),
      s('private-temp', 0, 'the provider runs in the attempt folder and has its own TEMP and TMP'),
      c('cleaned-and-released', 0, 'the attempt succeeds, the folder is verified and removed completely, and only then the reply is released'),
      s('verified-first', 0, 'nothing is started before the folder was verified and that was journaled'),
      c('launch-order', 0, 'the whole durable journal order holds, up to removed before eligibility'),
      s('real-containment', 6, 'the provider ran in the job of the pinned launcher, which was reported empty'),
    ],
  },
  {
    id: 'NA-02',
    title: 'Cancellation, timeout, failure and a second process left behind',
    claims: [
      c('cancelled', 0, 'a cancelled attempt gives no reply and its folder is removed'),
      s('cancelled-processes', 6, 'after a cancellation the provider and its second process have ended'),
      c('timed-out', 0, 'an attempt over its deadline gives no reply and its folder is removed'),
      s('timed-out-processes', 6, 'after a timeout the provider has ended'),
      c('failed', 0, 'a failed provider gives no reply and its folder is removed'),
      c('left-behind', 6, 'a second process that outlives a successful provider is ended with the job, before the folder is read'),
      c('still-launching', 0, 'none of these blocks the next launch'),
    ],
  },
  {
    id: 'NA-03',
    title: 'Junctions and symbolic links are removed as names, their targets stay',
    claims: [
      c('junctions-removed', 2, 'junctions in the folder and in a subfolder are recorded as links and removed'),
      s('junction-targets', 2, 'the targets of the junctions and their content are untouched'),
      c('symlinks-removed', 2, 'a file and a folder symbolic link are removed the same way', true),
      s('symlink-targets', 2, 'the targets of the symbolic links are untouched', true),
    ],
  },
  {
    id: 'NA-04',
    title: 'Locked, still open and delete-pending files',
    claims: [
      c('locked', 3, 'a file that another handle locks gives A1 locked-entry; the reply is released, the folder kept, launches continue'),
      c('locked-restart', 3, 'after a restart the folder is still kept while the lock lasts'),
      c('locked-later', 3, 'once the lock is gone, the next start-up pass removes the folder'),
      c('open-shared', 3, 'a handle that permits deletion gives a clean removal or A1 removal-pending, nothing else'),
      c('pending-at-removal', 3, 'a deletion that is still pending gives A1 removal-pending and stops the removal', true),
      c('pending-at-inventory', 3, 'an entry that is already marked for deletion is never taken as a clean folder', true),
    ],
  },
  {
    id: 'NA-05',
    title: 'Read-only files',
    claims: [
      c('read-only', 3, 'a read-only file gives A2 read-only-entry; the reply is released, launches continue'),
      c('read-only-untouched', 3, 'no removal is tried and the attribute is not changed'),
      c('read-only-restart', 3, 'a restart does not try again and does not block'),
    ],
  },
  {
    id: 'NA-06',
    title: 'Hard links',
    claims: [
      s('hard-link-outside', 4, 'a file with a second name outside the folder gives B4; the reply is withheld and nothing is removed'),
      s('hard-link-inside', 4, 'two names of one file inside the folder give B4 as well'),
      s('hard-link-blocks', 4, 'the next launch is refused, also after a restart'),
      c('hard-link-resumes', 4, 'launches resume once the folder is removed by hand and acknowledged'),
      s('acknowledge-early', 0, 'acknowledge() is refused while the folder is still there'),
      s('hard-link-target', 4, 'the file outside keeps its content'),
    ],
  },
  {
    id: 'NA-07',
    title: 'Replaced files and folders',
    claims: [
      c('folder-before-inventory', 5, 'an attempt folder replaced before the inventory gives B1; nothing in the new folder is touched'),
      c('file-at-removal', 5, 'a file replaced after the inventory gives B1; the new file is not removed'),
      c('subfolder-at-removal', 5, 'a subfolder replaced after the inventory gives B1; the new subfolder is not removed'),
      c('folder-at-removal', 5, 'an attempt folder replaced after the inventory gives B1; the new folder is not removed'),
      c('new-entry', 5, 'an entry added after the inventory gives B1 and stays'),
      c('replacement-withheld', 5, 'every one of these replies is withheld'),
    ],
  },
  {
    id: 'NA-08',
    title: 'Timing of ordinary attempts',
    claims: [c('timing', 7, 'every phase of ten ordinary attempts was measured (figures in the report; no limit applies)')],
  },
  {
    id: 'NA-09',
    title: 'Crashes: during removal, before the launch, during execution; entries nobody accounts for',
    claims: [
      c('crash-removal', 6, 'after a crash in the middle of a removal the next start removes the rest, and the reply stays withheld'),
      c('crash-before-launch', 6, 'after a crash before the launch the folder is kept, unchanged and without blocking launches'),
      s('crash-processes', 6, 'when Boardroom ends abruptly, launcher, provider and second process end without its help'),
      s('crash-running', 6, 'after a crash during execution the attempt is unresolved (C4), its folder kept, and no launch is allowed'),
      s('crash-acknowledge-early', 0, 'the folder cannot be acknowledged while its processes are not accounted for'),
      c('crash-acknowledge', 0, 'launches resume after processes and folder were both accounted for'),
      s('foreign-entry', 0, 'an entry no attempt accounts for refuses launches and is never touched'),
      c('after-crashes', 0, 'a normal attempt works again afterwards'),
    ],
  },
];
