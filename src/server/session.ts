/**
 * Local session for the browser application (Assignment 007A, M3; spec v0.3 rule 4).
 *
 * - A random 32-byte session key lives in a file beside the database, created
 *   exclusively and readable by the owner only where the platform supports it.
 *   It never leaves the server and is never logged.
 * - The session cookie and the CSRF token are derived from the key (HMAC), so a
 *   browser that opened Boardroom once stays signed in across restarts.
 * - A launch token is random for each server start. Opening
 *   /launch/<token> (the link printed in the terminal) is the only way to obtain
 *   the cookie.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';

export const COOKIE_NAME = 'br_session';
export const CSRF_HEADER = 'x-boardroom-csrf';
const KEY_HEX = /^[0-9a-f]{64}$/;

export function loadOrCreateSessionKey(file: string): Buffer {
  let text: string | null = null;
  try {
    text = fs.readFileSync(file, 'utf8').trim();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  if (text === null) {
    const hex = randomBytes(32).toString('hex');
    const fd = fs.openSync(file, 'wx', 0o600);
    try {
      fs.writeSync(fd, `${hex}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return Buffer.from(hex, 'hex');
  }
  if (!KEY_HEX.test(text)) throw new Error(`the session key file is damaged; it was left unchanged: ${file}`);
  return Buffer.from(text, 'hex');
}

function derive(key: Buffer, purpose: string): string {
  return createHmac('sha256', key).update(purpose).digest('base64url');
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export class LocalSession {
  readonly cookieValue: string;
  readonly csrf: string;
  readonly launchToken: string;

  constructor(key: Buffer, launchToken: string = randomBytes(24).toString('base64url')) {
    if (key.length !== 32) throw new Error('session key must be 32 bytes');
    this.cookieValue = derive(key, 'boardroom-session-cookie-v1');
    this.csrf = derive(key, 'boardroom-csrf-v1');
    this.launchToken = launchToken;
  }

  /** True when the Cookie header carries exactly one valid session cookie. */
  hasValidCookie(cookieHeader: string | undefined): boolean {
    if (cookieHeader === undefined) return false;
    const values = cookieHeader.split(';').map((p) => p.trim()).filter((p) => p.startsWith(`${COOKIE_NAME}=`)).map((p) => p.slice(COOKIE_NAME.length + 1));
    return values.length === 1 && same(values[0]!, this.cookieValue);
  }

  validCsrf(header: string | string[] | undefined): boolean {
    return typeof header === 'string' && same(header, this.csrf);
  }

  validLaunch(token: string): boolean {
    return same(token, this.launchToken);
  }

  setCookieHeader(): string {
    // Lax: sent on top-level navigation (the terminal link); commands additionally need Origin and the CSRF header.
    return `${COOKIE_NAME}=${this.cookieValue}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`;
  }
}
