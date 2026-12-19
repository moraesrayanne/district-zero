import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createStatfsDiskUsage } from './index';

let folder: string | undefined;

afterEach(() => {
  if (folder !== undefined) rmSync(folder, { recursive: true, force: true });
  folder = undefined;
});

describe('createStatfsDiskUsage', () => {
  it('reads the space of the disk that holds the folder', async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'dz-disk-'));

    const reading = await createStatfsDiskUsage(folder).read();

    expect(reading.totalBytes).toBeGreaterThan(0);
    expect(reading.usedBytes).toBeGreaterThan(0);
    expect(reading.totalBytes).toBeGreaterThanOrEqual(reading.usedBytes);
  });

  it('fails when the folder does not exist', async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'dz-disk-'));

    await expect(createStatfsDiskUsage(path.join(folder, 'missing')).read()).rejects.toThrow();
  });
});
