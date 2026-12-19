/**
 * Environment access for the readiness diagnostic.
 *
 * Variable NAMES may be listed freely. A VALUE may be read only for a short,
 * fixed list of non-secret location variables (PATH, APPDATA, ...). Any
 * attempt to read another value throws, so a programming mistake cannot
 * turn into a credential read. Credential and routing variables are
 * classified by name only, with the M0A billing guard's own rules.
 */
import { CREDENTIAL_VARIABLE_NAMES, isDenylistedName, PROVIDER_HOME_VARIABLES, PROXY_VARIABLE_NAMES, providerForVariable } from '../m0/billing-guard.ts';
import type { EnvFinding, ReadinessProvider } from './types.ts';

/** The only variables whose values the readiness diagnostic reads. None holds a secret. */
export const NON_SECRET_VALUE_NAMES: readonly string[] = [
  'PATH',
  'PATHEXT',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMW6432',
  'SYSTEMROOT',
  'PROCESSOR_ARCHITECTURE',
  'PROCESSOR_ARCHITEW6432',
  'HOME',
  'XDG_DATA_HOME',
  // 005B.2B (ADR-007 V5): further location variables, read only to keep the work root apart from them.
  'TEMP',
  'TMP',
  'PROGRAMDATA',
  'WINDIR',
  'PUBLIC',
  'SYSTEMDRIVE',
];

export interface EnvView {
  /** Every variable name present (values untouched). */
  readonly names: readonly string[];
  /** True when the name is present (case-insensitive on Windows). */
  has(name: string): boolean;
  /** Value of an allowlisted, non-secret variable. Throws for any other name. */
  get(name: string): string | undefined;
}

export function createEnvView(env: Readonly<Record<string, string | undefined>>, platform: NodeJS.Platform): EnvView {
  const names = Object.keys(env);
  const ci = platform === 'win32';
  const find = (name: string): string | undefined => (ci ? names.find((n) => n.toUpperCase() === name.toUpperCase()) : names.find((n) => n === name));
  return {
    names,
    has: (name) => find(name) !== undefined,
    get: (name) => {
      if (!NON_SECRET_VALUE_NAMES.includes(name.toUpperCase())) {
        throw new Error(`readiness: refusing to read the value of a variable that is not on the non-secret list (${name.slice(0, 40)})`);
      }
      const key = find(name);
      if (key === undefined) return undefined;
      const v = env[key];
      return v === undefined || v.length === 0 ? undefined : v;
    },
  };
}

/** Grok switches that can re-enable Claude/Cursor compatibility scanning or memory (documented env overrides). */
const GROK_COMPAT_OVERRIDE = /^GROK_(CLAUDE|CURSOR)_[A-Z_]+$|^GROK_MEMORY$/;

/** Classify every credential, routing, provider-specific and proxy variable NAME. Values are never read. */
export function classifyEnvironmentNames(view: EnvView): EnvFinding[] {
  const out: EnvFinding[] = [];
  const homes = Object.values(PROVIDER_HOME_VARIABLES);
  for (const raw of view.names) {
    const name = raw.toUpperCase();
    if (PROXY_VARIABLE_NAMES.includes(name)) {
      out.push({ name, provider: null, category: 'proxy', effect: 'Affects network routing for programs that honour it. Boardroom never passes it to provider children.' });
      continue;
    }
    if (!isDenylistedName(name)) continue;
    const provider = providerForVariable(name);
    if (homes.includes(name)) {
      out.push({
        name,
        provider,
        category: 'provider-home',
        effect: 'Your own CLI uses this location. Boardroom never inherits it and gives its children their own dedicated home instead. Left unchanged.',
      });
    } else if (CREDENTIAL_VARIABLE_NAMES.includes(name)) {
      out.push({
        name,
        provider,
        category: 'credential-or-routing',
        effect: `Credential or paid-routing variable. Its value is never read. It is stripped from every Boardroom child, and the M0A billing guard blocks ${provider ?? 'provider'} launches while it is present in Boardroom's environment. Left unchanged.`,
      });
    } else if (GROK_COMPAT_OVERRIDE.test(name)) {
      out.push({
        name,
        provider: 'grok',
        category: 'grok-compat-override',
        effect: 'Overrides Grok compatibility scanning or memory for your own Grok use. Stripped from Boardroom children (where the dedicated config file turns these features off); the billing guard blocks Grok launches while it is present. Left unchanged.',
      });
    } else {
      out.push({
        name,
        provider,
        category: 'provider-specific',
        effect: `Provider-specific variable. Stripped from Boardroom children; the billing guard blocks ${provider ?? 'provider'} launches while it is present in Boardroom's environment. Left unchanged.`,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Names that the M0A guard would treat as blocking for a provider (everything routed to it except its home variable). */
export function blockingNamesFor(provider: ReadinessProvider, findings: readonly EnvFinding[]): string[] {
  return findings.filter((f) => f.provider === provider && f.category !== 'provider-home' && f.category !== 'proxy').map((f) => f.name);
}
