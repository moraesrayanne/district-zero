import { statfs } from 'node:fs/promises';
import { type DiskUsage } from '../../modules/metrics/ports';

// The space of the disk that holds the folder, not the size of the folder: the question is
// whether the disk is going to fill up.
export function createStatfsDiskUsage(folder: string): DiskUsage {
  return {
    async read() {
      const { blocks, bfree, bsize } = await statfs(folder);
      return { usedBytes: (blocks - bfree) * bsize, totalBytes: blocks * bsize };
    },
  };
}
