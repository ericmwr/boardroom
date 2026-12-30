/** The Windows side of X0 (Assignment 016C). Nothing here runs on import, and nothing in it is exercised in the cloud. */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NODE_SOURCE_FS } from '../../../src/projects/source.ts';
import { openWindowsLister } from '../../../src/projects/windows-lister.ts';
import { createWindowsProbe } from '../../../src/readiness/metadata-probe.ts';
import { NamedPipeWriterLock } from '../../../src/workroot/writer-lock.ts';
import { HarnessError } from '../../native-s3/support/case.ts';
import type { ContainerPorts } from '../../native-s3/support/container.ts';
import { childProcessTracked, currentLedger } from '../../native-s3/support/processes.ts';
import { privateBoardroom, privateReader } from './open.ts';
import type { OpenWorld, World } from './world.ts';

/** UV_FS_O_EXLOCK (libuv, include/uv/win.h): the file is opened with share mode 0. */
const O_EXCLUSIVE_LOCK = 0x10000000;

export function nativeOpen(container: ContainerPorts): OpenWorld {
  return async (base) => {
    if (process.platform !== 'win32') throw new Error('the native world exists on Windows only');
    const systemRoot = Object.entries(process.env).find(([k]) => k.toUpperCase() === 'SYSTEMROOT')?.[1];
    if (systemRoot === undefined) throw new HarnessError('the Windows folder is not named by the environment');
    await privateBoardroom(base, container);
    const probe = createWindowsProbe({ systemRoot, parentEnv: process.env });
    const pipe = randomBytes(32).toString('hex'); // never the real user's lock
    const attributes: World['attributes'] = () =>
      openWindowsLister({
        systemRoot,
        parentEnv: process.env,
        start: (x, args, env) => {
          const child = spawn(x, args, { env, shell: false, windowsHide: true, stdio: 'pipe' });
          let done = false;
          const exited = new Promise<void>((r) => child.once('close', () => {
            done = true;
            r();
          }));
          currentLedger().track(childProcessTracked('the process that lists a source folder', child, exited, () => done));
          return child;
        },
      });
    return {
      kind: 'native',
      base,
      use: (p) => p,
      rel: (p) => base.rel(p),
      env: { USERPROFILE: base.temp.path, LOCALAPPDATA: base.path, SystemRoot: systemRoot },
      homeDir: base.temp.path,
      probe,
      lock: () => new NamedPipeWriterLock(pipe),
      platform: 'win32',
      attributes,
      sourceFs: NODE_SOURCE_FS,
      hold: (p) => {
        const fd = fs.openSync(p, fs.constants.O_RDONLY | O_EXCLUSIVE_LOCK);
        return () => fs.closeSync(fd);
      },
      markOnlineOnly: (p) => {
        // Sets the "offline" attribute of this run's own, just created file. Node cannot; attrib.exe is part of Windows and ends before this returns.
        const r = spawnSync(path.win32.join(systemRoot, 'System32', 'attrib.exe'), ['+O', p], { env: { SystemRoot: systemRoot }, shell: false, windowsHide: true, timeout: 30_000 });
        if (r.signal !== null) throw new HarnessError('attrib.exe did not end by itself');
        return r.status === 0;
      },
      removeFolderLink: (p) => fs.rmdirSync(p),
      inheritsPrivate: privateReader(probe),
    };
  };
}
