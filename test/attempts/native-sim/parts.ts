/**
 * Simulated parts for a whole rehearsal session (Assignment 010D; cloud only).
 * The runner, the case bodies and every accepted S3 rule are the real ones;
 * the fixture helper, the drive, the probe and the launcher are imitations.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SuiteParts } from '../../../tools/native-attempts/run.ts';
import { fileIdentityFromStats } from '../../../src/workroot/file-identity.ts';
import { HELPER_VERSION } from '../../../src/workroot/helper-protocol.ts';
import type { AttemptBase } from '../../native-attempts/support/base.ts';
import type { Platform } from '../../native-attempts/support/platform.ts';
import { componentsOf } from '../../native-s3/support/boundary.ts';
import type { ContainerPorts } from '../../native-s3/support/container.ts';
import { fakeWindows, SDDL_A, SDDL_HOME, SID, tempDir } from '../../readiness/helpers.ts';
import { world } from '../../s3/support/integration-world.ts';
import { SIM_LOCAL, SIM_TEMP, simBoundary, simDrive, simPlatform, simRemovePorts, type SimSpec } from './platform.ts';

const CRASH_CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'crash-child.ts');

export interface RehearsalOptions {
  deletion?: SimSpec['deletion'];
  /** Changes one case's platform (fault injection into the rehearsal). */
  tamper?: (p: Platform) => Platform;
}

export interface Rehearsal {
  parts: SuiteParts;
  /** Host path of the simulated Local folder. */
  local: string;
}

export function rehearsal(o: RehearsalOptions = {}): Rehearsal {
  const w = fakeWindows('na');
  const drive = simDrive(w.root);
  const host = (p: string): string => drive.hostOf(p);
  for (const p of [SIM_LOCAL, SIM_TEMP]) fs.mkdirSync(host(p), { recursive: true });
  const b = simBoundary(host);
  const top = host('C:\\');
  const winOf = (h: string): string => `C:\\${path.relative(top, h).replaceAll('/', '\\')}`;
  const container: ContainerPorts = {
    ...b,
    knownLocal: async () => SIM_LOCAL,
    createPrivate: async (target, chain) => {
      const started = ((BigInt(Date.now() - 1_000) + 11_644_473_600_000n) * 10_000n).toString();
      fs.mkdirSync(host(target));
      const identity = fileIdentityFromStats(fs.lstatSync(host(target), { bigint: true }));
      return {
        started: true,
        blocked: null,
        pid: 4242,
        ready: { helper: HELPER_VERSION, variant: 'test', pid: 4242, creationTime: started },
        result: { outcome: 'created', identity, ancestorIdentities: [...chain], linkCount: 1, verify: 'ok', sddl: SDDL_A.replace(`G:${SID.user}`, ''), sddlDigest: 'x' },
        violation: null,
        exitCode: 0,
        completion: 'clean',
      };
    },
  };
  const open = async (base: AttemptBase): Promise<Platform> => {
    const workRoot = base.abs('wr');
    // The shared drive with this case's own profile and journal, as on Windows.
    const own = fakeWindows('na-case');
    const x = world('na', { shareWith: { w: { ...own, root: w.root } } as never, workRoot, rootId: randomUUID(), security: { ancestor: SDDL_HOME }, helperChain: () => componentsOf(base.path, 'win32').map(host) });
    const r = await x.run();
    if (r.outcome !== 'ready') throw new Error(`simulated work root: ${r.outcome} ${r.refusal ?? ''} ${r.refusalDetail ?? r.stop?.detail ?? ''}`);
    // On Windows the journal is the creation evidence; here the objects the simulated creation just made are taken as they are.
    for (const [rel, kind] of [['wr', 'helper-dir'], ['wr\\attempts', 'dir'], ['wr\\boardroom-work-root.json', 'file']] as const) base.adopt(rel, kind, { kind: 'child-record', identity: b.lstat(base.abs(rel)).identity });
    const p = simPlatform({ root: w.root, profileRoot: own.root, workRoot, env: own.env as Record<string, string>, profile: own.profile, deletion: o.deletion ?? 'pending' }, CRASH_CHILD);
    return o.tamper?.(p) ?? p;
  };
  return {
    local: host(SIM_LOCAL),
    parts: {
      kind: 'simulated',
      container,
      inventory: { platform: 'win32', env: b.env, tmpdir: b.tmpdir, realpath: b.realpath, lstat: b.lstat, attributes: b.attributes, knownLocal: async () => SIM_LOCAL, readdir: (p) => fs.readdirSync(host(p)) },
      remove: simRemovePorts(b, host, winOf),
      open,
      outputRoot: tempDir('na-out'),
      powershell: async () => null,
    },
  };
}
