/**
 * Windows command-line construction for the containment launcher
 * (Assignment 004A, proposal 003A section 5.2).
 *
 * The launcher receives the provider's complete command line and passes it
 * unchanged to CreateProcessW. To keep arguments arriving exactly as they did
 * when Node.js started the provider itself, the command line is built here
 * with the same rules libuv uses (src/win/process.c: make_program_args and
 * quote_cmd_arg), and the launcher never parses or re-quotes it.
 *
 * The provider parses its command line with the Microsoft C runtime rules
 * (CommandLineToArgvW / the CRT argv parser). libuv's quoting is designed to
 * round-trip through those rules; test T33 checks the round trip with an
 * independent implementation of the parser.
 */

/** Maximum length of a CreateProcessW command line, in UTF-16 code units, without the terminator. */
export const MAX_WINDOWS_CMDLINE_UNITS = 32_766;

/**
 * Quote one argument exactly as libuv's quote_cmd_arg does.
 *
 * libuv builds the quoted form back to front and reverses it; this is the
 * same algorithm, kept in that shape so it can be compared line by line.
 */
export function quoteWindowsArg(source: string): string {
  if (source.length === 0) return '""';
  // No quotation needed.
  if (!/[ \t"]/.test(source)) return source;
  // No embedded double quotes or backslashes: wrap the whole thing in quotes.
  if (!/["\\]/.test(source)) return `"${source}"`;
  // Expected input/output (libuv comments):
  //   input : hello"world     output: "hello\"world"
  //   input : hello""world    output: "hello\"\"world"
  //   input : hello\world     output: hello\world
  //   input : hello\\world    output: hello\\world
  //   input : hello\"world    output: "hello\\\"world"
  //   input : hello\\"world   output: "hello\\\\\"world"
  //   input : hello world\    output: "hello world\\"
  const out: string[] = [];
  let quoteHit = true;
  for (let i = source.length; i > 0; --i) {
    const c = source[i - 1]!;
    out.push(c);
    if (quoteHit && c === '\\') {
      out.push('\\');
    } else if (c === '"') {
      quoteHit = true;
      out.push('\\');
    } else {
      quoteHit = false;
    }
  }
  return `"${out.reverse().join('')}"`;
}

/**
 * The complete command line for CreateProcessW: the program path followed by
 * every argument, each quoted with quoteWindowsArg and separated by one
 * space, as libuv's make_program_args does when windowsVerbatimArguments is
 * false (Node.js puts the file name first in argv).
 */
export function buildWindowsCommandLine(file: string, args: readonly string[]): string {
  return [file, ...args].map(quoteWindowsArg).join(' ');
}

/**
 * Reference parser for the Microsoft C runtime command-line rules (2008 and
 * later): used only by tests and by the cloud fake launcher to prove that
 * buildWindowsCommandLine round-trips. The first token (program name) is
 * parsed with the simpler program-name rule.
 */
export function parseWindowsCommandLine(cmd: string): string[] {
  const argv: string[] = [];
  let i = 0;
  // Program name: up to the next space/tab, or a quoted span; no escapes.
  let prog = '';
  if (cmd[0] === '"') {
    i = 1;
    while (i < cmd.length && cmd[i] !== '"') prog += cmd[i++];
    if (i < cmd.length) i++;
  } else {
    while (i < cmd.length && cmd[i] !== ' ' && cmd[i] !== '\t') prog += cmd[i++];
  }
  argv.push(prog);
  for (;;) {
    while (i < cmd.length && (cmd[i] === ' ' || cmd[i] === '\t')) i++;
    if (i >= cmd.length) break;
    let arg = '';
    let inQuotes = false;
    while (i < cmd.length) {
      const c = cmd[i]!;
      if (!inQuotes && (c === ' ' || c === '\t')) break;
      if (c === '\\') {
        let n = 0;
        while (i < cmd.length && cmd[i] === '\\') {
          n++;
          i++;
        }
        if (cmd[i] === '"') {
          arg += '\\'.repeat(Math.floor(n / 2));
          if (n % 2 === 1) {
            arg += '"';
            i++;
          }
        } else {
          arg += '\\'.repeat(n);
        }
        continue;
      }
      if (c === '"') {
        if (inQuotes && cmd[i + 1] === '"') {
          // "" inside quotes: literal quote (post-2008 CRT rule).
          arg += '"';
          i += 2;
          continue;
        }
        inQuotes = !inQuotes;
        i++;
        continue;
      }
      arg += c;
      i++;
    }
    argv.push(arg);
  }
  return argv;
}
