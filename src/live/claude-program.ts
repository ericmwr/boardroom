/**
 * Two Claude Code programs side by side (Assignment 016D-1A).
 *
 * Without an option Boardroom finds the installed program, as before. With
 * `--claude-program <full path with its drive>` it looks at exactly that file
 * instead, for Claude only. The option chooses a file; it never approves one: signature,
 * approved SHA-256, home, budget and every other check stay the same, and a
 * file that fails is not replaced by the installed one. Starting without the
 * option is the way back.
 */

/**
 * Read and compared in the cloud on 2026-12-30 (016D-1A record), so that a
 * refusal can name it. A candidate is NOT approved: nothing here is read
 * by the approval, which stays in APPROVED_EXECUTABLE_IDENTITIES.
 */
export const CLAUDE_CANDIDATE = Object.freeze({
  version: '2.1.358',
  sha256: '3aa9da6362ba934b2fd096415918aab8281aa8c9d0fd03341477de9fbfaf5454',
  sizeBytes: 328_540_832,
});

/** Why this text cannot name the program, or null. A look at the text only; the file is judged by the readiness check. */
export function claudeProgramProblem(p: string): string | null {
  // `path.win32.isAbsolute` also accepts `\x` without a drive, which Windows completes with the current drive (A-082-03).
  // So the drive is required, and every part has to be a plain name: no `..`, no second colon, no ending that Windows drops.
  const parts = p.slice(3).split(/[\\/]/);
  if (!/^[A-Za-z]:[\\/]/.test(p) || parts.some((s) => !/^[^:]*[^:. ]$/.test(s))) return '--claude-program needs the full path of a file on this computer, starting with its drive, for example C:\\';
  if (parts.at(-1)!.toLowerCase() !== 'claude.exe') return '--claude-program must name a file called claude.exe';
  // Boardroom's own folder holds nothing else: a program there would block every provider.
  if (/(?:^|[\\/])appdata[\\/]local[\\/]boardroom[\\/]/i.test(p)) return "--claude-program must not be inside Boardroom's own folder";
  return null;
}

/** Official minimum version for a model (model page and release notes, read 2026-12-30). Models that every approved program knows are not listed. */
const NEEDS: Readonly<Record<string, readonly [number, number, number]>> = { 'claude-sonnet-5-6': [2, 1, 354] };

/** True when the approved program is known to be too old for the model, or its version cannot be read. */
export function programTooOld(model: string, version: string): boolean {
  const need = NEEDS[model];
  if (need === undefined) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)(?:\.\d+)?$/.exec(version);
  if (m === null) return true;
  for (let i = 0; i < 3; i++) {
    const d = Number(m[i + 1]) - need[i]!;
    if (d !== 0) return d < 0;
  }
  return false;
}
