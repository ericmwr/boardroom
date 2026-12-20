/**
 * Stage B (EC-1, read-only, Windows): S3-W21. Owner and principal classes
 * of the real profile chain, %TEMP% and %LOCALAPPDATA% (and Boardroom\
 * and state\ when present), C:\'s owner refined and its capability
 * principal. One run of the read-only probe; nothing is created, changed
 * or listed. Reports carry principal classes only, never SIDs.
 *
 * Also reports the facts the later stages depend on (implementation
 * record section 5): whether %TEMP% is private (required before any
 * weakened fixture descriptor), and the G9 and owner-class verdicts of the
 * chain above %TEMP% (the integrated C0 preflight evaluates them for the
 * fixture work roots in stage D).
 *
 * 005B.3F.2 (design R): also the read-only design R preflight: both
 * sources of the Local folder, the real Local chain with both detections,
 * the owner set, G9, the fixture-only G10 on Local, the token, and the
 * layout lengths in UTF-16 units against the 100-unit limit. It creates
 * nothing; stages C and D repeat it themselves before every run.
 */
import path from 'node:path';
import { buildProbeTree } from '../../../src/readiness/fs-guard.ts';
import { ancestorOwnerClass, evaluateAncestorRights, parseSddl, rightsLabel, SID_ADMINISTRATORS, SID_SYSTEM, SID_TRUSTED_INSTALLER, type TokenInfo } from '../../../src/readiness/sddl.ts';
import { componentsOf, folderPrivacy } from '../support/boundary.ts';
import { Blocked, type NativeCase } from '../support/case.ts';
import { layoutLengths, verifyLocalParent } from '../support/container.ts';
import { evaluateCreationRights } from '../support/g10.ts';
import { requireTier } from '../support/gate.ts';
import { runProbe, windowsBoundaryPorts, windowsContainerPorts } from '../support/native-env.ts';

const WELL_KNOWN: Readonly<Record<string, string>> = {
  [SID_SYSTEM]: 'SYSTEM',
  [SID_ADMINISTRATORS]: 'Administrators',
  [SID_TRUSTED_INSTALLER]: 'TrustedInstaller',
  'S-1-5-32-545': 'Users',
  'S-1-5-11': 'Authenticated Users',
  'S-1-1-0': 'Everyone',
  'S-1-3-0': 'CREATOR OWNER',
  'S-1-3-4': 'OWNER RIGHTS',
  'S-1-5-4': 'INTERACTIVE',
  'S-1-5-32-547': 'Power Users',
};

/** A principal class for a report: never the SID. */
export function principalClass(sid: string, token: TokenInfo): string {
  if (sid === token.userSid) return 'current user';
  const w = WELL_KNOWN[sid];
  if (w !== undefined) return w;
  if (sid.startsWith('S-1-15-3-')) return 'capability';
  if (sid.startsWith('S-1-15-2-')) return 'app package';
  if (sid.startsWith('S-1-5-80-')) return 'service';
  if (sid.startsWith('S-1-5-21-')) return token.groupSids.includes(sid) ? 'group of the current user' : 'another account or group';
  return 'other well-known';
}

export function describeAcl(sddl: string, token: TokenInfo): string {
  const p = parseSddl(sddl);
  if (!p.ok) return `unparsed (${p.reason})`;
  const d = p.sd.dacl;
  if (d === null) return 'no DACL';
  if (d.nullDacl) return 'NULL DACL';
  const flags = (a: (typeof d.aces)[number]) => ['OI', 'CI', 'IO', 'NP', 'ID'].filter((f) => a.flags[f as 'OI']).join('');
  return `${d.protected ? 'protected' : 'not protected'}; ${d.aces.map((a) => `${a.kind} ${principalClass(a.sid, token)} ${rightsLabel(a.mask)}${flags(a) === '' ? '' : ` [${flags(a)}]`}`).join('; ')}`;
}

export const STAGE_B_CASES: readonly NativeCase[] = [
  {
    id: 'S3-W21',
    stage: 'B',
    needsBase: false,
    body: async (ctx) => {
      requireTier(ctx.auth, 'ec1');
      const ports = windowsBoundaryPorts();
      const profile = ports.env('USERPROFILE');
      const lad = ports.env('LOCALAPPDATA');
      const temp = ports.tmpdir();
      if (profile === undefined || lad === undefined) throw new Blocked('USERPROFILE or LOCALAPPDATA is not set');
      const labelled: [string, string][] = [];
      const add = (p: string, label: string) => {
        if (!labelled.some(([x]) => x.toLowerCase() === p.toLowerCase())) labelled.push([p, label]);
      };
      for (const c of componentsOf(profile, 'win32')) add(c, c.length === 3 ? 'drive root' : c.toLowerCase() === profile.toLowerCase() ? '%USERPROFILE%' : '<profile ancestor>');
      for (const c of componentsOf(lad, 'win32')) if (c.length > profile.length) add(c, c.toLowerCase() === lad.toLowerCase() ? '%LOCALAPPDATA%' : '%USERPROFILE%\\AppData');
      for (const c of componentsOf(temp, 'win32')) if (c.length > lad.length) add(c, c.toLowerCase() === temp.toLowerCase() ? '%TEMP%' : '<temp ancestor>');
      add(path.win32.join(lad, 'Boardroom'), '%LOCALAPPDATA%\\Boardroom (if present)');
      add(path.win32.join(lad, 'Boardroom', 'state'), '%LOCALAPPDATA%\\Boardroom\\state (if present)');
      const nodes = buildProbeTree(labelled.map(([p]) => ({ path: p, api: path.win32, caseInsensitive: true, acl: 'leaf' as const })));
      const sec = await runProbe(nodes, `${profile.slice(0, 2)}\\`);
      if (sec === null || sec.token === null) throw new Blocked('the read-only probe did not run or did not report the token');
      const token = sec.token;
      ctx.note(`token: elevated ${String(token.elevated)}`);
      if (token.elevated) throw new Blocked('the window is elevated ("Run as administrator"): every owner and access fact would be UNCERTAIN (I-2); rerun from a normal window');
      for (const [p, label] of labelled) {
        const i = nodes.findIndex((n) => n.path.toLowerCase() === p.toLowerCase());
        const r = i === -1 ? null : sec.paths[i];
        if (r === null || r === undefined) {
          ctx.note(`${label}: no result`);
          continue;
        }
        if (r.error !== null) {
          ctx.note(`${label}: ${r.error}`);
          continue;
        }
        const owner = ancestorOwnerClass(r.sddl, { token });
        const g9 = evaluateAncestorRights(r.sddl, { token });
        const reparse = r.attributes !== null && (r.attributes & 0x400) !== 0;
        const g10 = label === '%LOCALAPPDATA%' ? `; G10 ${evaluateCreationRights(r.sddl, { token }).verdict}` : '';
        ctx.note(`${label}: owner ${owner}; reparse ${String(reparse)}; G9 ${g9.verdict}${g10}; privacy ${folderPrivacy({ sddl: r.sddl, token })}; ${r.sddl === null ? 'no access list' : describeAcl(r.sddl, token)}`);
      }
      const tempIdx = nodes.findIndex((n) => n.path.toLowerCase() === temp.toLowerCase());
      const tempRes = tempIdx === -1 ? null : sec.paths[tempIdx];
      const tempPrivate = tempRes === null || tempRes === undefined ? 'uncertain' : folderPrivacy({ sddl: tempRes.sddl, token });
      ctx.note(`fixture precondition: %TEMP% privacy ${tempPrivate} (stage D refuses weakened descriptors unless private)`);
      const drive = nodes.findIndex((n) => n.path.length === 3);
      const dr = drive === -1 ? null : sec.paths[drive];
      if (dr?.sddl !== null && dr?.sddl !== undefined) {
        const pp = parseSddl(dr.sddl);
        if (pp.ok && pp.sd.dacl !== null) {
          const caps = pp.sd.dacl.aces.filter((a) => a.sid.startsWith('S-1-15-3-'));
          ctx.note(`drive root capability entries: ${caps.length === 0 ? 'none' : caps.map((a) => `${a.kind} ${rightsLabel(a.mask)} [${['OI', 'CI', 'IO', 'NP', 'ID'].filter((f) => a.flags[f as 'OI']).join('')}]`).join('; ')}`);
        }
      }
      // Design R preflight (read-only; informational here: stage B passes either way, stages C and D refuse on it).
      const pre = await verifyLocalParent(windowsContainerPorts());
      const units = layoutLengths(lad.length);
      ctx.note(`design R preflight: ${pre.ok ? 'PASS' : `REFUSED (${pre.reason})`}; lengths in UTF-16 units: Local ${units.local}, run container ${units.container}, case base ${units.base}, longest helper target ${units.longestTarget} (limit 100; Local at most ${units.maxLocal}; ${units.fits ? 'fits' : 'DOES NOT FIT'})`);
      ctx.note(`volume: ${sec.volume === null ? 'unknown' : `${sec.volume.driveType} ${sec.volume.driveFormat ?? '?'}`}`);
      return { outcome: 'PASS' };
    },
  },
];
