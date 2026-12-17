import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWriteGuard } from '../../core/write-guard';
import { parseResultFile } from '../../modules/backup/result-file';
import { createFakeClock } from '../clock';
import { createSimulatedBackupTrigger, SIMULATED_BACKUP_MS } from './simulated-trigger';

const NOW = new Date('2026-03-04T05:00:00.000Z');
const clock = createFakeClock(NOW);

let runDir: string;
let scheduled: { task: () => Promise<void>; ms: number }[];
const resultPath = () => path.join(runDir, 'backup-result.json');
const result = () => {
  const parsed = parseResultFile(readFileSync(resultPath(), 'utf8'));
  if (!parsed.ok) throw new Error(parsed.problems.join(', '));
  return parsed.file;
};
const trigger = (writeGuard = createWriteGuard({ ok: true })) =>
  createSimulatedBackupTrigger({
    runDir,
    writeGuard,
    clock,
    logger: { warn: vi.fn() },
    schedule: (task, ms) => scheduled.push({ task, ms }),
  });

beforeEach(() => {
  runDir = mkdtempSync(path.join(tmpdir(), 'dz-sim-trigger-'));
  scheduled = [];
  clock.set(NOW);
});
afterEach(() => rmSync(runDir, { recursive: true, force: true }));

describe('the simulated trigger', () => {
  it('writes running now and success a few seconds later, in a file the reader accepts', async () => {
    await trigger().request();

    expect(result()).toMatchObject({ status: 'running', startedAt: NOW, lastSuccessAt: null });
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]?.ms).toBe(SIMULATED_BACKUP_MS);

    clock.advance(SIMULATED_BACKUP_MS);
    await scheduled[0]?.task();

    const done = result();
    expect(done).toMatchObject({ status: 'success', startedAt: NOW });
    expect(done.finishedAt?.getTime()).toBe(NOW.getTime() + SIMULATED_BACKUP_MS);
    expect(done.lastSuccessAt).toEqual(done.finishedAt);
    expect(done.snapshotId).toMatch(/^[0-9a-f]{8}$/);
    expect(readdirSync(runDir)).toEqual(['backup-result.json']);
  });

  it('keeps the last success while the new backup runs', async () => {
    writeFileSync(
      resultPath(),
      JSON.stringify({
        version: 1,
        status: 'success',
        startedAt: '2026-03-03T06:00:00Z',
        finishedAt: '2026-03-03T06:03:00Z',
        lastSuccessAt: '2026-03-03T06:03:00Z',
      }),
    );

    await trigger().request();

    expect(result().lastSuccessAt?.toISOString()).toBe('2026-03-03T06:03:00.000Z');
  });

  it('does not start another one while one runs', async () => {
    await trigger().request();
    await trigger().request();

    expect(scheduled).toHaveLength(1);
  });

  it('never leaves a request waiting', async () => {
    const simulated = trigger();
    await simulated.request();

    await expect(simulated.pending()).resolves.toBeNull();
  });

  it('refuses with WRITES_BLOCKED when the writes are blocked', async () => {
    const blocked = createWriteGuard({
      ok: false,
      failures: [{ dir: 'run', reason: 'NOT_WRITABLE' }],
    });

    await expect(trigger(blocked).request()).rejects.toMatchObject({ code: 'WRITES_BLOCKED' });
    expect(readdirSync(runDir)).toEqual([]);
  });
});
