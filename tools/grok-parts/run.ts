/**
 * Read-only check of the programs Grok unpacked (Assignment 013A.1, A-054-03).
 *
 *   npm run grok:parts
 *
 * For the time between the unpacking and the first sign-in: hashes the installed
 * grok.exe and compares every file in the dedicated Grok folder with the
 * reviewed checksum list and layout, through the same `programPartsProblem` that guards
 * every launch. It takes no options, starts no program, writes nothing, opens
 * no other file of the Grok folder and authorizes nothing. Its output is one
 * fixed sentence and never a path.
 *
 * Exit codes: 0 = every file is the reviewed one. 1 = usage error.
 * 3 = anything else, a file that could not be read included.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { programPartsProblem, programPartsText, type ReviewedParts } from '../../src/live/program-parts.ts';

export interface GrokPartsDeps {
  env: Readonly<Record<string, string | undefined>>;
  /** Test only: synthetic programs. The command's own entry point never supplies it. */
  reviewed?: Readonly<Record<string, ReviewedParts>>;
}

/** Everything the command says, without a path or a system message. */
export function checkGrokParts(d: GrokPartsDeps): { code: 0 | 3; text: string } {
  const refused = (why: string): { code: 3; text: string } => ({ code: 3, text: `RESULT: REFUSED. ${why} Do not sign in.` });
  const profile = d.env.USERPROFILE;
  const local = d.env.LOCALAPPDATA;
  if (!profile || !local || !path.isAbsolute(profile) || !path.isAbsolute(local)) return refused('The Windows folders of this user are not known here.');
  let sha256: string;
  try {
    sha256 = createHash('sha256').update(fs.readFileSync(path.join(profile, '.grok', 'bin', 'grok.exe'))).digest('hex');
  } catch {
    return refused('The installed grok.exe was not found or could not be read.');
  }
  const problem = programPartsProblem('grok', sha256, path.join(local, 'Boardroom', 'providers', 'grok'), d.reviewed);
  if (problem !== null) return refused(`${programPartsText(problem)} (${problem})`);
  return { code: 0, text: 'RESULT: ALL UNPACKED PROGRAMS MATCH the reviewed Grok version. Nothing was started or changed. No sign-in or question is authorized by this.' };
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (process.argv.length > 2) {
    process.stderr.write('grok:parts takes no options.\n');
    process.exitCode = 1;
  } else {
    const r = checkGrokParts({ env: process.env });
    process.stdout.write(`${r.text}\n`);
    process.exitCode = r.code;
  }
}
