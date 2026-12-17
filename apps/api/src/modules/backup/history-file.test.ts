import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseHistoryFile } from './history-file';

const FIXTURES = new URL('../../../test/fixtures/backup/history/', import.meta.url);
const sample = (name: string) => readFileSync(new URL(name, FIXTURES), 'utf8');

const line = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    status: 'success',
    startedAt: '2026-01-02T06:00:01Z',
    finishedAt: '2026-01-02T06:03:40Z',
    ...extra,
  });

describe('parseHistoryFile', () => {
  it('reads the valid sample, newest first', () => {
    const { runs, ignored } = parseHistoryFile(sample('valid.jsonl'));

    expect(ignored).toBe(0);
    expect(runs.map((run) => run.startedAt.toISOString())).toEqual([
      '2026-01-04T06:00:02.000Z',
      '2026-01-03T06:00:01.000Z',
      '2026-01-02T06:00:01.000Z',
    ]);
    expect(runs[0]).toMatchObject({
      status: 'success',
      snapshotId: 'ef56ab78',
      sizeBytes: 2483178496,
      origin: 'scheduled',
      removed: false,
    });
    expect(runs[1]).toMatchObject({ status: 'failure', reason: 'lock_timeout', exitCode: 1 });
  });

  it('reads the removed snapshot and the manual origin', () => {
    const { runs } = parseHistoryFile(sample('removed-and-manual.jsonl'));

    expect(runs.map((run) => [run.origin, run.removed])).toEqual([
      ['manual', false],
      ['scheduled', false],
      ['scheduled', true],
    ]);
  });

  it('drops a last line that was cut, without counting it', () => {
    const { runs, ignored } = parseHistoryFile(sample('truncated-last-line.jsonl'));

    expect(runs).toHaveLength(1);
    expect(ignored).toBe(0);
  });

  it('refuses a line that is not JSON in the middle and keeps the others', () => {
    const { runs, ignored } = parseHistoryFile(sample('invalid-line-in-the-middle.jsonl'));

    expect(runs).toHaveLength(2);
    expect(ignored).toBe(1);
  });

  it('reads an empty file as no runs', () => {
    expect(parseHistoryFile(sample('empty.jsonl'))).toEqual({ runs: [], ignored: 0 });
  });

  it('accepts a field it does not know and keeps an unknown reason as `unknown`', () => {
    const { runs, ignored } = parseHistoryFile(sample('future-fields.jsonl'));

    expect(ignored).toBe(0);
    expect(runs.map((run) => run.reason)).toEqual(['unknown', undefined]);
  });

  it('ignores a line of another version', () => {
    const { runs, ignored } = parseHistoryFile(sample('different-version.jsonl'));

    expect(runs).toHaveLength(1);
    expect(ignored).toBe(1);
  });

  it('keeps the last line when the same start appears twice', () => {
    const { runs } = parseHistoryFile(sample('repeated-start.jsonl'));

    expect(runs).toHaveLength(1);
    expect(runs[0]?.removed).toBe(true);
  });

  it('accepts a complete last line without the final line break', () => {
    expect(parseHistoryFile(line()).runs).toHaveLength(1);
  });

  it('refuses a run that finishes before it starts, a bad snapshot id and a negative size', () => {
    const text = [
      line({ finishedAt: '2026-01-02T05:00:00Z' }),
      line({ startedAt: '2026-01-03T06:00:01Z', snapshotId: 'NOT-HEX' }),
      line({ startedAt: '2026-01-04T06:00:01Z', sizeBytes: -1 }),
      '',
    ].join('\n');

    expect(parseHistoryFile(text)).toEqual({ runs: [], ignored: 3 });
  });

  it('refuses a start in the future beyond the limit', () => {
    const text = `${line()}\n${line({ startedAt: '2026-06-01T00:00:00Z', finishedAt: '2026-06-01T00:01:00Z' })}\n`;

    const { runs, ignored } = parseHistoryFile(text, {
      latestStart: new Date('2026-01-10T00:00:00Z'),
    });

    expect(runs).toHaveLength(1);
    expect(ignored).toBe(1);
  });

  it('turns an unknown origin into scheduled and a bad `removed` into false', () => {
    const { runs } = parseHistoryFile(`${line({ origin: 'alien', removed: 'yes' })}\n`);

    expect(runs[0]).toMatchObject({ origin: 'scheduled', removed: false });
  });
});
