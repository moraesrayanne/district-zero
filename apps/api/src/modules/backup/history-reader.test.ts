import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock } from '../../platform/clock';
import { createCapturedLogger } from '../../platform/logger';
import { MAX_HISTORY_FILE_BYTES } from './constants';
import { createHistoryReader } from './history-reader';

const FIXTURES = new URL('../../../test/fixtures/backup/history/', import.meta.url);
const fixturePath = (name: string) => new URL(name, FIXTURES);

let runDir: string;
let target: string;
beforeEach(() => {
  runDir = mkdtempSync(path.join(tmpdir(), 'dz-backup-history-'));
  target = path.join(runDir, 'backup-history.jsonl');
});
afterEach(() => {
  rmSync(runDir, { recursive: true, force: true });
});

function setup() {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'info' });
  const clock = createFakeClock(new Date('2026-01-10T12:00:00Z'));
  return {
    captured,
    reader: createHistoryReader({ runDir, clock, logger: captured.logger }),
  };
}

describe('createHistoryReader', () => {
  it('says missing when there is no file', async () => {
    expect(await setup().reader.read()).toEqual({ kind: 'missing' });
  });

  it('reads the runs of the file, newest first', async () => {
    copyFileSync(fixturePath('valid.jsonl'), target);

    const read = await setup().reader.read();

    expect(read).toMatchObject({ kind: 'read', ignored: 0 });
    expect(read.kind === 'read' && read.runs.map((run) => run.status)).toEqual([
      'success',
      'failure',
      'success',
    ]);
  });

  it('reads an empty file as no runs', async () => {
    copyFileSync(fixturePath('empty.jsonl'), target);

    expect(await setup().reader.read()).toEqual({ kind: 'read', runs: [], ignored: 0 });
  });

  it('warns how many lines were refused, never their content', async () => {
    writeFileSync(
      target,
      '{"version":1,"note":"TOPSECRET-VALUE"}\n{"version":1,"status":"success","startedAt":"2026-01-02T06:00:01Z","finishedAt":"2026-01-02T06:03:40Z"}\n',
    );
    const { reader, captured } = setup();

    const read = await reader.read();

    expect(read).toMatchObject({ kind: 'read', ignored: 1 });
    expect(captured.text()).toContain('lines of the backup history were refused');
    expect(captured.text()).not.toContain('TOPSECRET');
  });

  it('refuses a start further ahead than the clock tolerance', async () => {
    writeFileSync(
      target,
      '{"version":1,"status":"success","startedAt":"2026-01-10T12:30:00Z","finishedAt":"2026-01-10T12:34:00Z"}\n',
    );

    expect(await setup().reader.read()).toMatchObject({ kind: 'read', runs: [], ignored: 1 });
  });

  it('refuses a file over the size limit', async () => {
    writeFileSync(target, 'x'.repeat(MAX_HISTORY_FILE_BYTES + 1));
    const { reader, captured } = setup();

    expect(await reader.read()).toEqual({ kind: 'unreadable' });
    expect(captured.text()).toContain('the backup history was refused');
  });

  it('refuses a link', async ({ skip }) => {
    const real = path.join(runDir, 'elsewhere.jsonl');
    copyFileSync(fixturePath('valid.jsonl'), real);
    try {
      symlinkSync(real, target);
    } catch {
      // Windows without the privilege to create links.
      skip();
    }

    expect(await setup().reader.read()).toEqual({ kind: 'unreadable' });
  });

  it('says unreadable when the path cannot be looked at', async () => {
    mkdirSync(target);

    expect(await setup().reader.read()).toEqual({ kind: 'unreadable' });
  });

  it('reads again when the file changes, and warns only once per change', async () => {
    writeFileSync(target, 'not json\n');
    const { reader, captured } = setup();

    await reader.read();
    await reader.read();
    expect(captured.lines().filter((entry) => entry.ignored === 1)).toHaveLength(1);

    copyFileSync(fixturePath('valid.jsonl'), target);
    utimesSync(target, new Date(), new Date(Date.now() + 5000));
    expect(await reader.read()).toMatchObject({ kind: 'read', ignored: 0 });
  });

  it('forgets what it read when the file disappears', async () => {
    copyFileSync(fixturePath('valid.jsonl'), target);
    const { reader } = setup();
    await reader.read();

    rmSync(target);

    expect(await reader.read()).toEqual({ kind: 'missing' });
  });
});
