import { createHash } from 'node:crypto';

/** Full SHA-256 of test data (fixtures only). */
export function sha256Of(b: Buffer | string): string {
  return createHash('sha256').update(b).digest('hex');
}
