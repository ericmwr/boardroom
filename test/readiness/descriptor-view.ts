/**
 * Test support (005B.3F.3H, A-033-01): builds the numeric descriptor view
 * that the probe reports next to an SDDL text, the way the probe's
 * RawSecurityDescriptor reading would for the same descriptor. Synthetic
 * SIDs only. Relative aliases in the text (for example LA) are given their
 * numeric SID through `aliases`, as the binary descriptor would hold it;
 * this module never resolves anything by itself.
 */
import { parseSddl } from '../../src/readiness/sddl.ts';
import { CONTROL, type DescriptorView } from '../../src/readiness/sddl-resolution.ts';

const TYPES: Readonly<Record<string, number>> = { A: 0, D: 1, AU: 2, AL: 3, OA: 5, OD: 6, OU: 7, OL: 8 };
const FLAG_BITS: Readonly<Record<string, number>> = { OI: 0x01, CI: 0x02, NP: 0x04, IO: 0x08, ID: 0x10, SA: 0x40, FA: 0x80, CR: 0x20, TP: 0x40 };

/** The numeric view of an SDDL text; relative aliases are replaced from `aliases` (alias to numeric SID) first. */
export function viewOf(sddl: string, aliases: Readonly<Record<string, string>> = {}): DescriptorView {
  let text = sddl;
  for (const [alias, sid] of Object.entries(aliases)) {
    text = text.replace(new RegExp(`(O:|G:|;)${alias}(?=[G:D(;)]|$)`, 'g'), (_m, pre: string) => `${pre}${sid}`);
    text = text.replace(new RegExp(`;${alias}\\)`, 'g'), `;${sid})`);
  }
  const p = parseSddl(text);
  if (!p.ok) throw new Error(`viewOf: test SDDL not parseable after alias replacement: ${p.reason}`);
  const d = p.sd.dacl;
  let control = 0;
  if (d !== null) {
    control |= CONTROL.DACL_PRESENT;
    if (d.protected) control |= CONTROL.DACL_PROTECTED;
    if (d.autoInherited) control |= CONTROL.DACL_AUTO_INHERITED;
    if (d.autoInheritReq) control |= CONTROL.DACL_AUTO_INHERIT_REQ;
  }
  return {
    control,
    owner: p.sd.owner,
    group: p.sd.group,
    aces:
      d === null || d.nullDacl
        ? null
        : d.aces.map((a) => {
            let flags = 0;
            for (const f of ['OI', 'CI', 'NP', 'IO', 'ID'] as const) if (a.flags[f]) flags |= FLAG_BITS[f]!;
            for (const f of a.flags.other) flags |= FLAG_BITS[f] ?? 0;
            const type = TYPES[a.type];
            if (type === undefined) throw new Error(`viewOf: no binary type for ${a.type}`);
            return { type, flags, mask: a.mask, sid: a.sid };
          }),
  };
}

/** A wire path entry as the probe prints it: the SDDL text with its numeric view. */
export function wirePath(attributes: number, sddl: string | null, aliases: Readonly<Record<string, string>> = {}): { attributes: number; sddl: string | null; descriptor: DescriptorView | null; error: null } {
  return { attributes, sddl, descriptor: sddl === null ? null : viewOf(sddl, aliases), error: null };
}
