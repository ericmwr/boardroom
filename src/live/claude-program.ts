/**
 * Two Claude Code programs side by side (Assignment 016D-1A).
 *
 * Without an option Boardroom finds the installed program, as before. With
 * `--claude-program <full path>` it looks at exactly that file instead, for
 * Claude only. The option chooses a file; it never approves one: signature,
 * approved SHA-256, home, budget and every other check stay the same, and a
 * file that fails is not replaced by the installed one. Starting without the
 * option is the way back.
 */
import path from 'node:path';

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
  const w = path.win32;
  if (!w.isAbsolute(p) || /^[\\/]{2}/.test(p) || p.split(/[\\/]/).some((s) => s === '..' || s === '.')) return '--claude-program needs the full path of a file on this computer';
  if (w.basename(p).toLowerCase() !== 'claude.exe') return '--claude-program must name a file called claude.exe';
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
