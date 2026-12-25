/** The crash child of the cloud rehearsal: the same body as on Windows, on the simulated platform. Test fixture only. */
import { fileURLToPath } from 'node:url';
import type { CrashRequest } from '../../native-attempts/support/bench.ts';
import { crashChild, refuse } from '../../native-attempts/support/crash.ts';
import { simBoundary, simDrive, simPlatform, type SimSpec } from './platform.ts';

if (process.platform === 'win32' || process.argv[2] === undefined) refuse('cloud rehearsal only');
const req = JSON.parse(process.argv[2]) as CrashRequest;
const spec = req.platform as SimSpec;
await crashChild(req, simBoundary((p) => simDrive(spec.root).hostOf(p)), simPlatform(spec, fileURLToPath(import.meta.url)));
