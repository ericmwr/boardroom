/**
 * Names and Windows attributes of a source folder (Assignment 016C).
 *
 * Node reports links and junctions, but not that a file exists only online or
 * that an entry is another kind of reparse point, and reading such a file would
 * download it. So one Windows PowerShell 5.1 process, started from its system
 * path with a fixed script and a minimal environment, answers questions while a
 * folder is being looked at. It is the same Windows component the readiness
 * check uses, and the only process this part of Boardroom starts: no program,
 * hook or tool of a project is ever run.
 *
 * Questions and answers are single lines on its standard input and output;
 * paths and names travel as Base64, never as part of a command. The script
 * reads attributes and folder listings only. It opens no file, follows no
 * reparse point and has no command that changes anything. Boardroom decides
 * which folder is listed, one at a time, after checking it.
 *
 *   V path   ->  V type format      drive type and file system
 *   A path   ->  A attributes       of the entry itself
 *   L path   ->  E attributes name  (each entry), then "."
 *   anything refused or failed  ->  ! code
 *
 * Windows behaviour is unproven until X0 has been run (docs/milestones/016C).
 */
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { ATTRIBUTE_DIRECTORY, ATTRIBUTE_REPARSE_POINT, buildProbeInvocation, PROBE_INPUT_VARIABLE } from '../readiness/metadata-probe.ts';

/** FILE_ATTRIBUTE_OFFLINE, _RECALL_ON_OPEN and _RECALL_ON_DATA_ACCESS (winnt.h): the content is not on this PC. */
export const ATTRIBUTE_ONLINE_ONLY = 0x1000 | 0x40000 | 0x400000;

export interface ListedName {
  name: string;
  attributes: number;
}

/** Null: the question could not be answered. */
export interface AttributeSource {
  volume(root: string): Promise<{ type: string; format: string } | null>;
  attributes(p: string): Promise<number | null>;
  list(p: string): Promise<ListedName[] | null>;
  close(): void;
}

export const LISTER_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::ASCII)',
  '$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), [Text.Encoding]::ASCII)',
  '$u = [Text.Encoding]::Unicode',
  // Long paths: the "\\?\" form. Names are then taken exactly as they are.
  "function Full([string]$b) { $p = $u.GetString([Convert]::FromBase64String($b)); if ($p.Length -ge 240 -and -not $p.StartsWith('\\\\')) { $p = '\\\\?\\' + $p }; $p }",
  "$out.WriteLine('READY'); $out.Flush()",
  'while ($null -ne ($q = $in.ReadLine())) {',
  '  try {',
  '    $p = Full $q.Substring(2)',
  '    switch ($q[0]) {',
  "      'V' { $d = New-Object System.IO.DriveInfo($p); $out.WriteLine('V ' + $d.DriveType + ' ' + $d.DriveFormat) }",
  "      'A' { $out.WriteLine('A ' + [int][System.IO.File]::GetAttributes($p)) }",
  "      'L' {",
  '        $a = [int][System.IO.File]::GetAttributes($p)',
  `        if (($a -band ${ATTRIBUTE_DIRECTORY}) -eq 0 -or ($a -band ${ATTRIBUTE_REPARSE_POINT}) -ne 0) { $out.WriteLine('! not-plain') }`,
  '        else {',
  '          $s = New-Object System.Text.StringBuilder',
  '          foreach ($e in (New-Object System.IO.DirectoryInfo($p)).EnumerateFileSystemInfos()) {',
  "            [void]$s.Append('E ').Append([int]$e.Attributes).Append(' ').Append([Convert]::ToBase64String($u.GetBytes($e.Name))).Append(\"`n\")",
  '          }',
  "          $out.Write($s.ToString()); $out.WriteLine('.')",
  '        }',
  '      }',
  "      default { $out.WriteLine('! unknown') }",
  '    }',
  "  } catch { $out.WriteLine('! failed') }",
  '  $out.Flush()',
  '}',
].join('\n');

const decodeName = (b: string): string => Buffer.from(b, 'base64').toString('utf16le');
const encodePath = (p: string): string => Buffer.from(p, 'utf16le').toString('base64');
const MAX_ANSWER = 256 * 1024 * 1024;

export interface ListerOptions {
  systemRoot: string;
  parentEnv: Readonly<Record<string, string | undefined>>;
  /** Time for one answer. */
  timeoutMs?: number;
  /** Tests: another process with the same questions and answers. */
  start?: (executable: string, args: string[], env: Record<string, string>) => ChildProcessWithoutNullStreams;
}

/** Starts the process. Any failure, silence or malformed answer closes it, and every later question gets null. */
export function openWindowsLister(o: ListerOptions): AttributeSource {
  const inv = buildProbeInvocation({ systemRoot: o.systemRoot, parentEnv: o.parentEnv }, []);
  delete inv.env[PROBE_INPUT_VARIABLE];
  const args = [...inv.args.slice(0, -1), Buffer.from(LISTER_SCRIPT, 'utf16le').toString('base64')];
  const child = (o.start ?? ((x, a, env) => spawn(x, a, { env, shell: false, windowsHide: true, stdio: 'pipe' })))(inv.executable, args, inv.env);

  let dead = false;
  let buffer = '';
  let lines: string[] = [];
  let size = 0;
  let waiting: { done: (lines: string[]) => boolean; resolve: (lines: string[] | null) => void; timer: NodeJS.Timeout } | null = null;
  const end = (): void => {
    if (!dead) child.kill();
    dead = true;
    if (waiting !== null) {
      clearTimeout(waiting.timer);
      waiting.resolve(null);
      waiting = null;
    }
  };
  child.on('error', end);
  child.on('close', end);
  child.stdin.on('error', end);
  child.stderr.resume();
  child.stdout.setEncoding('latin1');
  child.stdout.on('data', (d: string) => {
    size += d.length;
    if (size > MAX_ANSWER) return end();
    const parts = (buffer + d).split('\n');
    buffer = parts.pop()!;
    for (const x of parts) lines.push(x.replace(/\r$/, ''));
    if (waiting === null) return lines.length > 0 ? end() : undefined; // an answer nobody asked for
    if (!waiting.done(lines)) return;
    const w = waiting;
    waiting = null;
    clearTimeout(w.timer);
    w.resolve(lines);
    return undefined;
  });
  const answer = (done: (lines: string[]) => boolean): Promise<string[] | null> =>
    new Promise((resolve) => {
      lines = [];
      size = 0;
      waiting = { done, resolve, timer: setTimeout(end, o.timeoutMs ?? 60_000) };
    });
  // One question at a time, in order.
  let queue: Promise<unknown> = answer((l) => l.length > 0).then((l) => (l?.length === 1 && l[0] === 'READY' ? undefined : end()));
  const ask = (q: string, done: (lines: string[]) => boolean): Promise<string[] | null> => {
    const r = queue.then(() => {
      if (dead) return null;
      const a = answer(done);
      child.stdin.write(`${q}\n`);
      return a;
    });
    queue = r;
    return r;
  };
  const one = (l: string[]): boolean => l.length > 0;

  return {
    volume: async (root) => {
      const m = /^V ([A-Za-z]+) (\S+)$/.exec((await ask(`V ${encodePath(root)}`, one))?.[0] ?? '');
      return m === null ? null : { type: m[1]!, format: m[2]! };
    },
    attributes: async (p) => {
      const m = /^A (-?\d{1,10})$/.exec((await ask(`A ${encodePath(p)}`, one))?.[0] ?? '');
      return m === null ? null : Number(m[1]) >>> 0;
    },
    list: async (p) => {
      const l = await ask(`L ${encodePath(p)}`, (x) => x.at(-1) === '.' || x.at(-1)?.startsWith('!') === true);
      if (l === null || l.at(-1) !== '.') return null;
      const out: ListedName[] = [];
      for (const x of l.slice(0, -1)) {
        const m = /^E (-?\d{1,10}) ([A-Za-z0-9+/=]+)$/.exec(x);
        if (m === null) {
          end();
          return null;
        }
        out.push({ name: decodeName(m[2]!), attributes: Number(m[1]) >>> 0 });
      }
      return out;
    },
    close: () => {
      child.stdin.end();
      end();
    },
  };
}
