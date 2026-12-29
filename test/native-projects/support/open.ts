/** The private Boardroom folder of one X0 case and the parts both worlds share (Assignment 016C). */
import path from 'node:path';
import { buildProbeTree } from '../../../src/readiness/fs-guard.ts';
import { evaluateInheritedFile } from '../../../src/readiness/inherited-file.ts';
import type { MetadataProbe } from '../../../src/readiness/metadata-probe.ts';
import { evaluateInheritedContract } from '../../../src/readiness/sddl.ts';
import type { AttemptBase } from '../../native-attempts/support/base.ts';
import { HarnessError } from '../../native-s3/support/case.ts';
import { ancestorIdentitiesOf, type ContainerPorts, validatePrivateCreation } from '../../native-s3/support/container.ts';

/**
 * Creates `Boardroom` directly in the case base, with the private descriptor
 * and by the pinned fixture helper, exactly like the case base itself. The
 * case base stands in for %LOCALAPPDATA% and the run folder for the profile.
 */
export async function privateBoardroom(base: AttemptBase, container: ContainerPorts): Promise<void> {
  const t = base.helperTarget('Boardroom');
  if (!t.ok) throw new HarnessError(`the fixture's Boardroom folder was not prepared: ${t.reason}`);
  const chain = ancestorIdentitiesOf([...base.temp.chain.map((c) => c.identity), base.temp.identity, base.identity]);
  const run = await container.createPrivate(t.target, chain);
  const { result, problem } = validatePrivateCreation(run, chain);
  const made = base.registerHelperResult('Boardroom', 'private', problem === null ? result : null);
  if (problem !== null || made === null || made.provenance !== 'created' || result?.outcome !== 'created' || result.verify !== 'ok') throw new HarnessError(`the fixture's Boardroom folder was not created (${problem ?? result?.outcome ?? 'no result'})`);
}

/** One own probe run and the two reviewed rules for inherited private permissions. */
export function privateReader(probe: MetadataProbe): (p: string, type: 'directory' | 'file') => Promise<boolean> {
  return async (p, type) => {
    const nodes = buildProbeTree([{ path: p, api: path, caseInsensitive: true, acl: type === 'directory' ? 'leaf' : 'none', ...(type === 'file' ? { fileAcl: true } : {}) }]);
    const r = (await probe.probe([], { nodes, volumeRoot: null })).security;
    const at = nodes.findIndex((n) => n.path.toLowerCase() === p.toLowerCase());
    const sddl = r?.paths[at]?.sddl ?? null;
    if (r == null || r.token === null || sddl === null) return false;
    return (type === 'directory' ? evaluateInheritedContract('C', sddl, { token: r.token }).outcome : evaluateInheritedFile(sddl, { token: r.token })) === 'MET';
  };
}
