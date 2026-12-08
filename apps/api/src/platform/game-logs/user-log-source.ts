import fs from 'node:fs/promises';
import path from 'node:path';
import { type UserLogRead, type UserLogSource } from '../../modules/server/players/ports';

// One read takes at most this much, so a file of days is read in turns and never at once.
export const READ_CHUNK_BYTES = 1024 * 1024;

const SUFFIX = '_user.txt';

interface Cursor {
  file: string;
  // Bytes already given out: always the end of a line.
  offset: number;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

// The *_user.txt with the most recent modification in the root of the folder (the name starts
// with day-month-year, which does not sort by date).
async function newestUserLog(dir: string): Promise<string | null> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  let newest: { file: string; modifiedMs: number } | null = null;
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(SUFFIX)) continue;
    const { mtimeMs } = await fs.stat(path.join(dir, entry.name));
    if (newest === null || mtimeMs > newest.modifiedMs) {
      newest = { file: entry.name, modifiedMs: mtimeMs };
    }
  }
  return newest?.file ?? null;
}

// Read only: it opens the file for reading and nothing else.
export function createUserLogSource({ dir }: { dir: string }): UserLogSource {
  let cursor: Cursor | null = null;

  async function readFrom(file: string): Promise<UserLogRead> {
    const full = path.join(dir, file);
    const { size } = await fs.stat(full);

    const restarted = cursor === null || cursor.file !== file || size < cursor.offset;
    const start = restarted || cursor === null ? 0 : cursor.offset;
    if (restarted) cursor = { file, offset: 0 };

    const length = Math.min(size - start, READ_CHUNK_BYTES);
    if (length <= 0) return { kind: 'read', restarted, text: '', more: false };

    const handle = await fs.open(full, 'r');
    let bytes: Buffer;
    try {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      bytes = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }

    // Up to the last line break: the line being written stays for the next read. A line longer
    // than the chunk is given out as it is, or the source would never move on.
    const lastBreak = bytes.lastIndexOf(0x0a);
    const fullChunk = bytes.length === READ_CHUNK_BYTES;
    const end = lastBreak >= 0 ? lastBreak + 1 : fullChunk ? bytes.length : 0;
    cursor = { file, offset: start + end };

    return {
      kind: 'read',
      restarted,
      // Bytes that are not UTF-8 become the replacement character.
      text: bytes.subarray(0, end).toString('utf8'),
      more: start + end < size && end > 0,
    };
  }

  return {
    async read() {
      let file: string | null;
      try {
        file = await newestUserLog(dir);
      } catch (error) {
        if (errorCode(error) === 'ENOENT') return { kind: 'missing' };
        cursor = null;
        return { kind: 'unreadable' };
      }
      if (file === null) {
        cursor = null;
        return { kind: 'missing' };
      }
      try {
        return await readFrom(file);
      } catch {
        // The next read tries again from the start.
        cursor = null;
        return { kind: 'unreadable' };
      }
    },

    forget() {
      cursor = null;
    },
  };
}
