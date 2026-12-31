/**
 * The fixed inputs of the question-free extension check (Assignment 016D-1E):
 * three command lines, the environment of the started program, and the two
 * messages it gets. Pure.
 *
 * The command lines are the ones Boardroom really uses, changed only where a
 * check without a question needs it: messages instead of text on standard
 * input, and no Reader. No third message exists here, and no user message.
 */
import path from 'node:path';
import { claudeArguments, LIVE_SETTINGS } from '../../src/live/arguments.ts';
import { claudeInvestigationArguments, INVESTIGATION_SETTINGS } from '../../src/live/investigation-arguments.ts';

export const SETUPS = ['default', 'proposed', 'ordinary'] as const;
export type Setup = (typeof SETUPS)[number];
export const SETUP_TEXT: Readonly<Record<Setup, string>> = {
  default: 'investigation, extensions as Claude Code sets them (as in X1)',
  proposed: 'investigation, extensions switched off by name (016D-1D)',
  ordinary: 'ordinary question, exactly as today',
};

/** The model of an investigation. No model is used: nothing is asked. */
export const MODELS = { investigation: 'claude-sonnet-5-6', ordinary: 'claude-sonnet-4-6' } as const;

function change(args: readonly string[], values: Readonly<Record<string, string>>): string[] {
  const out = [...args];
  for (const [flag, value] of Object.entries(values)) {
    const i = out.indexOf(flag);
    if (i < 0 || out.lastIndexOf(flag) !== i) throw new Error(`the command line has no single ${flag}`);
    out[i + 1] = value;
  }
  return out;
}

export function checkArguments(setup: Setup): readonly string[] {
  if (setup === 'ordinary') return Object.freeze([...change(claudeArguments(MODELS.ordinary), { '--input-format': 'stream-json', '--output-format': 'stream-json' }), '--verbose']);
  const settings = setup === 'proposed' ? INVESTIGATION_SETTINGS : LIVE_SETTINGS;
  // The port is a placeholder that never leaves this function.
  return Object.freeze(change(claudeInvestigationArguments(MODELS.investigation, 'http://127.0.0.1:1/reader'), { '--input-format': 'stream-json', '--mcp-config': '{"mcpServers":{}}', '--settings': JSON.stringify(settings) }));
}

export const REQUESTS = ['initialize', 'reload_plugins'] as const;
export type Request = (typeof REQUESTS)[number];
export const requestId = (r: Request): string => `boardroom-check-${r}`;
/** One whole line for standard input. */
export const requestLine = (r: Request): string => `${JSON.stringify({ type: 'control_request', request_id: requestId(r), request: { subtype: r } })}\n`;

/** Folders of one start, below its own folder. */
export const FOLDERS = ['home', 'user', 'user/AppData', 'user/AppData/Local', 'user/AppData/Roaming', 'temp', 'work'] as const;

/**
 * Every variable is set here; the only inherited values are the Windows
 * folder and drive. Windows adds missing names from Boardroom's own process
 * (WINDOWS_RUNTIME_ADDED_NAMES), so each of those has an invented value too.
 * The two switches are given as real variables, so that they count from the
 * first moment; Boardroom's settings give them only after the program has read them.
 */
export function checkEnvironment(root: string, proxyPort: number, windows: { systemRoot: string; systemDrive: string }, p: path.PlatformPath = path): Record<string, string> {
  const at = (rel: string): string => p.join(root, ...rel.split('/'));
  const user = at('user');
  const drive = p.parse(user).root.replace(/[\\/]+$/, '');
  const system = p.join(windows.systemRoot, 'System32');
  const proxy = `http://127.0.0.1:${proxyPort}`;
  return {
    SYSTEMROOT: windows.systemRoot, WINDIR: windows.systemRoot, SYSTEMDRIVE: windows.systemDrive,
    PATH: [p.join(system, 'WindowsPowerShell', 'v1.0'), system].join(p.delimiter), PATHEXT: '.COM;.EXE', COMSPEC: p.join(system, 'cmd.exe'),
    USERPROFILE: user, HOMEDRIVE: drive, HOMEPATH: user.slice(drive.length), APPDATA: at('user/AppData/Roaming'), LOCALAPPDATA: at('user/AppData/Local'),
    TEMP: at('temp'), TMP: at('temp'), USERNAME: 'check', USERDOMAIN: 'CHECK', LOGONSERVER: 'CHECK',
    CLAUDE_CONFIG_DIR: at('home'),
    HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY: '',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1',
  };
}
