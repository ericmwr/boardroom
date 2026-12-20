/**
 * A-025-02: exclusive file creation that yields creation evidence
 * (Assignment 005B.3E.1). The file is opened with O_EXCL (never an
 * existing name, never through a final link where the platform offers
 * O_NOFOLLOW), the identity of the creating descriptor (fstat) is reported
 * through `created` before anything is written, and only then the content
 * is written. A failure after `created` still leaves a file this run is
 * proven to have created; a failure before it leaves nothing this run can
 * claim (FixtureBase.createFile registers it as observed).
 */
import fs from 'node:fs';
import type { Identity } from './boundary.ts';

const CREATE = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0);

export function identityOfStats(st: fs.BigIntStats): Identity {
  return { dev: st.dev, ino: st.ino, birth: st.birthtimeNs > 0n ? st.birthtimeNs : null };
}

/** Opens exclusively, reports the creating descriptor's identity, then runs `write` on the descriptor; returns the final fstat. */
export function exclusiveCreate(abs: string, created: (id: Identity) => void, write: (fd: number) => void): fs.BigIntStats {
  const fd = fs.openSync(abs, CREATE, 0o600);
  try {
    created(identityOfStats(fs.fstatSync(fd, { bigint: true })));
    write(fd);
    return fs.fstatSync(fd, { bigint: true });
  } finally {
    fs.closeSync(fd);
  }
}

export function writeAll(fd: number, bytes: Uint8Array): void {
  let off = 0;
  while (off < bytes.length) off += fs.writeSync(fd, bytes, off, bytes.length - off);
}

/** The usual creator for FixtureBase.createFile: exclusive, evidence first, then the whole content. */
export function exclusiveWrite(data: string | Uint8Array): (abs: string, created: (id: Identity) => void) => void {
  const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  return (abs, created) => {
    exclusiveCreate(abs, created, (fd) => writeAll(fd, bytes));
  };
}
