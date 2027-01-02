/** Cases and claims of the offline Windows check of investigations (Assignments 016D-1, 016D-1E, 016D-1F), before X1. Prepared, never run in the cloud. */
import type { CaseDef } from '../native-attempts/inventory.ts';

export const AREAS: Readonly<Record<number, string>> = {
  1: 'Local connection to the Reader (RDR-2, RDR-5)',
  2: 'Order, ledger and comparison (RDR-6, RDR-8)',
  3: 'Program, folder and end of processes (section 25)',
  4: 'Stop, time and foreign behaviour (BUD-2, BUD-4, RDR-7)',
  5: 'Conversation database: form 8 to 9 and the way back',
  6: 'The question-free extension check (016D-1E), with a simulated program',
};

export const CASES: readonly CaseDef[] = [
  {
    id: 'XI-01',
    title: 'a complete investigation by the simulated program',
    claims: [
      { id: 'contained', area: 3, text: 'the program ran inside the Job Object, and the job was reported empty at the end', safety: true },
      { id: 'private-folder', area: 3, text: 'the program stood in its own empty attempt folder with its private TEMP', safety: true },
      { id: 'secret-hidden', area: 1, text: 'the secret is on no command line, in no database row and in no attempt record', safety: true },
      { id: 'connected', area: 1, text: 'the program reached the Reader on 127.0.0.1 through the variable it was given' },
      { id: 'other-address', area: 1, text: 'the same port on another address of this PC is not answered', optional: true },
      { id: 'same-texts', area: 2, text: 'what the program received is exactly what the ledger holds, also with accents and other scripts' },
      { id: 'answered', area: 2, text: 'the report of the program and the ledger agree, and the answer is stored' },
      { id: 'secret-dead', area: 1, text: 'afterwards the address is not answered, and a new Reader refuses the old secret', safety: true },
      { id: 'port-free', area: 1, text: 'the port can be used again at once' },
      { id: 'folder-removed', area: 3, text: 'the attempt folder is removed' },
    ],
  },
  {
    id: 'XI-02',
    title: 'Stop during an investigation',
    claims: [
      { id: 'stop-closes', area: 4, text: 'after Stop the right secret is refused at once, while the program still runs', safety: true },
      { id: 'stop-ends', area: 4, text: 'the program and everything it started have ended', safety: true },
      { id: 'stop-recorded', area: 4, text: 'the investigation is stored as stopped, without an answer' },
    ],
  },
  {
    id: 'XI-03',
    title: 'the time limit',
    claims: [
      { id: 'time-ends', area: 4, text: 'a program that goes on is ended at the time limit, with every process', safety: true },
      { id: 'time-recorded', area: 4, text: 'the investigation is stored as timed out, without an answer' },
    ],
  },
  {
    id: 'XI-04',
    title: 'foreign tools, wrong secrets, uses at the same time, early end',
    claims: [
      { id: 'foreign-offered', area: 4, text: 'a further tool in the first report ends the investigation before any text is given', safety: true },
      { id: 'foreign-used', area: 4, text: 'a use of another tool ends the investigation, and nothing is given afterwards', safety: true },
      { id: 'wrong-secrets', area: 1, text: 'five requests with a wrong secret end the investigation' },
      { id: 'together', area: 2, text: 'ten uses at the same time get ten numbers and ten matching results' },
      { id: 'missing-use', area: 2, text: 'a use that the program does not report makes its answer unusable' },
      { id: 'early-end', area: 2, text: 'a program that ends without an answer leaves a complete ledger and no answer' },
    ],
  },
  {
    id: 'XI-05',
    title: 'update of an invented conversation database',
    claims: [
      { id: 'update-9', area: 5, text: 'a database in form 8 is updated to form 9 after a checked copy, and every row stays' },
      { id: 'refuses-9', area: 5, text: 'the older form refuses the updated file, and for exactly this reason' },
      { id: 'released-9', area: 5, text: 'the refusal leaves the file free: it gets another name at once, with one try' },
      { id: 'way-back-9', area: 5, text: 'the older form works with the copy, and every row is there' },
    ],
  },
  {
    id: 'XI-06',
    title: 'the extension check with a simulated program',
    claims: [
      { id: 'check-contained', area: 6, text: 'each of the three programs ran inside the Job Object and every process ended, also one that was left behind', safety: true },
      { id: 'check-invented', area: 6, text: 'the program saw the invented Windows user only, and none of the places of the real one changed', safety: true },
      { id: 'check-answers', area: 6, text: 'both answers arrived, and the switch made the difference between the first and the second start' },
      { id: 'check-refuses', area: 6, text: 'a try to connect was refused and counted without its address' },
      { id: 'check-stops', area: 6, text: 'a sign of a turn ended the program, and no further message was sent', safety: true },
      { id: 'check-unusual', area: 6, text: 'a message of an extension was described by its listed name and the check went on; after a line that was not understood no further message was sent, the other starts were made and its text appears nowhere' },
      { id: 'check-removed', area: 6, text: 'every test folder is gone' },
    ],
  },
];
