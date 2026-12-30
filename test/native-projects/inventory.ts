/** Cases and claims of the project verification suite X0 (Assignment 016C; specification 0.4, section 25). Prepared, never run in the cloud. */
import type { CaseDef } from '../native-attempts/inventory.ts';

export const AREAS: Readonly<Record<number, string>> = {
  1: 'Reading a source folder (SNP-2, SNP-3, PRJ-1)',
  2: 'Links and other special entries (SNP-3, PRJ-6)',
  3: 'Changes while Boardroom reads (SNP-2, SNP-6)',
  4: 'Private storage and deletion (SNP-7, SNP-10, SEC-10)',
  5: 'Size and time (SNP-5)',
  6: 'Conversation database: update from version 014C and the way back',
};

export const CASES: readonly CaseDef[] = [
  {
    id: 'XP-01',
    title: 'an ordinary invented project',
    claims: [
      { id: 'drive-answer', area: 1, text: 'Windows names the drive a fixed drive' },
      { id: 'names-agree', area: 1, text: 'the names and folder marks from Windows equal those of Node, also with accents and unusual characters' },
      { id: 'single-answers', area: 1, text: 'asked one by one, every unusual name and a long path get the same marks as in the listing' },
      { id: 'listing-bounded', area: 1, text: 'a folder with more names than allowed is refused by the helper, not cut' },
      { id: 'expected-contents', area: 1, text: 'the inspection takes exactly the expected files and gives every other entry its reason' },
      { id: 'secret-withheld', area: 1, text: 'the planted secret appears in no text that was taken', safety: true },
      { id: 'reproducible', area: 1, text: 'a second inspection gives the same number' },
      { id: 'long-paths', area: 1, text: 'a file whose full path is longer than 260 characters is read' },
      { id: 'locked-file', area: 1, text: 'a file that another program holds exclusively is reported as unreadable, and is read after its release' },
      { id: 'source-unchanged', area: 1, text: 'sizes, change times and identities of every source file are the same afterwards', safety: true },
    ],
  },
  {
    id: 'XP-02',
    title: 'links, second names and online-only files',
    claims: [
      { id: 'junction-left-out', area: 2, text: 'a junction is left out and nothing behind it is listed or opened', safety: true },
      { id: 'protected-place', area: 2, text: 'a protected folder, and an ordinary folder inside it, are refused as the source without being listed or opened', safety: true },
      { id: 'junction-as-source', area: 2, text: 'a source reached through a junction is refused' },
      { id: 'hard-link-left-out', area: 2, text: 'a file with a second name is left out and never opened' },
      { id: 'symlink-left-out', area: 2, text: 'a symbolic link is left out and never opened', optional: true },
      { id: 'online-only-left-out', area: 2, text: 'a file marked as not on this PC is left out and never opened', optional: true },
    ],
  },
  {
    id: 'XP-03',
    title: 'changes during the work',
    claims: [
      { id: 'file-changing', area: 3, text: 'a file that changes during every read is left out as changed' },
      { id: 'file-vanishing', area: 3, text: 'a file that disappears after the listing is left out as changed' },
      { id: 'folder-exchanged', area: 3, text: 'a folder exchanged for a junction stops the work, and nothing from the other place is taken', safety: true },
      { id: 'folder-linked-late', area: 3, text: 'a folder that becomes a junction after its parent was listed is left out and not entered', safety: true },
      { id: 'marked-late', area: 3, text: 'a file marked as not on this PC after its folder was listed is left out and never opened', optional: true },
      { id: 'change-between', area: 3, text: 'a change between preview and creation stops the creation; no snapshot is made' },
    ],
  },
  {
    id: 'XP-04',
    title: 'private storage, snapshots and deletion',
    claims: [
      { id: 'storage-private', area: 4, text: 'project folder and database have exactly the inherited private permissions', safety: true },
      { id: 'snapshot-stored', area: 4, text: 'a snapshot is created and its files are read again with their checked text' },
      { id: 'after-restart', area: 4, text: 'a new start opens the same snapshot' },
      { id: 'refresh', area: 4, text: 'a second snapshot names the changed, new and removed file, and the first one stays as it was' },
      { id: 'separate-projects', area: 4, text: 'two projects have separate database files, and neither holds text of the other', safety: true },
      { id: 'foreign-entry', area: 4, text: 'an entry that Boardroom did not create stops the use of project storage and is not removed', safety: true },
      { id: 'deleted', area: 4, text: 'after the deletion the database files and project folders are gone' },
      { id: 'source-kept', area: 4, text: 'creating and deleting snapshots changed no source file', safety: true },
    ],
  },
  {
    id: 'XP-05',
    title: 'size and time with 1,000 and 20,000 files',
    claims: [
      { id: 'complete-1000', area: 5, text: 'all of 1,000 files are inspected, stored, found by a text search and deleted' },
      { id: 'complete-20000', area: 5, text: 'all of 20,000 files are inspected, stored, found by a text search and deleted' },
      { id: 'above-limit', area: 5, text: 'one file above the limit is refused, not cut' },
    ],
  },
  {
    id: 'XP-06',
    title: 'update of an invented conversation database',
    claims: [
      { id: 'update', area: 6, text: 'a database in the form of version 014C (6) is updated to the current form after a checked copy, and every row stays' },
      { id: 'older-refuses', area: 6, text: 'the older form refuses the updated file, and for exactly this reason' },
      { id: 'file-released', area: 6, text: 'the refusal leaves the file free: it gets another name at once, with one try' },
      { id: 'way-back', area: 6, text: 'the older form works with the copy, and every row is there' },
    ],
  },
];
