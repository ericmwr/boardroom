/**
 * The simulated side of X0 (Assignment 016C). CLOUD REHEARSAL ONLY: the
 * session, the cases and the project code are the real ones; drive, helper,
 * permissions, attributes and locks are imitations. It shows that the suite
 * works and that its claims can fail. It proves nothing about Windows.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import { NODE_SOURCE_FS } from '../../../src/projects/source.ts';
import { FakeLockRegistry } from '../../../src/workroot/writer-lock.ts';
import type { SuiteParts } from '../../../tools/native-attempts/run.ts';
import { type Rehearsal, rehearsal } from '../../attempts/native-sim/parts.ts';
import { privateBoardroom, privateReader } from '../../native-projects/support/open.ts';
import type { OpenWorld, World } from '../../native-projects/support/world.ts';
import { emulatedProbe, SDDL_A, SDDL_B, SDDL_HOME, SDDL_PRIVATE_FILE } from '../../readiness/helpers.ts';
import { attributeWorld, HOST } from '../support.ts';

export interface SimOptions {
  /** Fault injection into the rehearsal. */
  tamper?: (w: World) => World;
}

export function simulated(o: SimOptions = {}): { r: Rehearsal; parts: SuiteParts; open: OpenWorld } {
  const r = rehearsal();
  const drive = path.dirname(r.local);
  const use = (p: string): string => path.join(drive, ...p.slice(3).split('\\'));
  const open: OpenWorld = async (base) => {
    await privateBoardroom(base, r.parts.container);
    const top = use(base.path);
    const app = path.join(top, 'Boardroom');
    const inner = emulatedProbe({ ancestor: SDDL_HOME });
    const probe: MetadataProbe = {
      name: 'emulated (rehearsal)',
      available: true,
      probe: async (files, security) => {
        const out = await inner.probe(files, security);
        out.security?.paths.forEach((x, k) => {
          const n = security!.nodes[k]!;
          if (x === null || x.sddl === null) return;
          if (n.path === app || n.path === top || n.path === path.dirname(top)) x.sddl = SDDL_A;
          else if (n.path.startsWith(`${app}/`)) x.sddl = n.fileAcl === true ? SDDL_PRIVATE_FILE : SDDL_B;
        });
        return out;
      },
    };
    const held = new Set<string>();
    const a = attributeWorld();
    const locks = new FakeLockRegistry();
    const w: World = {
      kind: 'simulated',
      base,
      use,
      rel: (p) => path.relative(top, p).replaceAll('/', '\\'),
      env: { USERPROFILE: path.dirname(top), LOCALAPPDATA: top },
      homeDir: path.dirname(top),
      probe,
      lock: () => locks.provider('writer'),
      realpath: (p) => p,
      platform: HOST,
      attributes: () => a.source,
      sourceFs: { ...NODE_SOURCE_FS, opened: { ...NODE_SOURCE_FS.opened, openRead: (p) => (held.has(p) ? (() => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); })() : NODE_SOURCE_FS.opened.openRead(p)) } },
      hold: (p) => {
        held.add(p);
        return () => void held.delete(p);
      },
      markOnlineOnly: (p) => (a.extra.set(p, 0x1000), true),
      removeFolderLink: (p) => fs.unlinkSync(p),
      inheritsPrivate: privateReader(probe),
    };
    return o.tamper?.(w) ?? w;
  };
  return { r, parts: r.parts, open };
}
