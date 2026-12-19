import fs from 'node:fs/promises';
import path from 'node:path';
import { FileAccessError } from './errors';

const WINDOWS_DRIVE = /^[a-zA-Z]:/;

// For the readers of the read-only folders (Workshop, logs, Steam): the path of `relative` inside
// `root`, once the links are followed. Refuses an absolute path, a `..`, a NUL byte and a link
// that leads out of the root. A file that does not exist is the reader's matter: the error of the
// system (ENOENT) goes through.
export async function resolveReadPath(root: string, relative: string): Promise<string> {
  if (relative.includes('\0')) throw new FileAccessError();
  if (path.isAbsolute(relative) || WINDOWS_DRIVE.test(relative)) throw new FileAccessError();
  const parts = relative.split(/[\\/]+/);
  if (parts.includes('..')) throw new FileAccessError();

  const realRoot = await fs.realpath(root);
  const real = await fs.realpath(path.join(realRoot, relative));
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new FileAccessError();
  return real;
}
