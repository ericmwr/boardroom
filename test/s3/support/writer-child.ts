/**
 * Child process for the S3.1 multi-process writer tests (Linux only;
 * Assignment 005B.3B, S3-L42, S3-L43, S3-L70). Started by the test with
 * the current Node executable and no shell.
 *
 * argv[2]: JSON { fixture, lock, name, mode }
 *   mode "create": run one writer transaction for roots/<name>, print its
 *                  result as one JSON line, exit 0
 *   mode "hold":   acquire the lock, print {"held":true}, then wait until
 *                  killed (lock release on process death)
 */
import { runWorkRootTransaction } from '../../../src/workroot/creation.ts';
import { LinuxAbstractSocketLock } from '../../../src/workroot/writer-lock.ts';
import { assertFixture, FixtureJournalStore, fixturePorts } from './fs-ports.ts';

const cfg = JSON.parse(process.argv[2] ?? '{}') as { fixture: string; lock: string; name: string; mode: 'create' | 'hold' };
assertFixture(cfg.fixture);
const lock = new LinuxAbstractSocketLock(cfg.lock);

if (cfg.mode === 'hold') {
  const r = await lock.tryAcquire();
  process.stdout.write(`${JSON.stringify({ held: r.kind === 'acquired' })}\n`);
  setInterval(() => undefined, 60_000);
} else {
  const store = new FixtureJournalStore(cfg.fixture);
  const { ports, pathDigest } = fixturePorts(cfg.fixture, cfg.name, lock, store);
  const result = await runWorkRootTransaction(ports, { pathDigest });
  store.close();
  process.stdout.write(`${JSON.stringify({ outcome: result.outcome, refusal: result.refusal, stop: result.stop, attempts: result.lock.attempts, released: result.lock.released })}\n`);
}
