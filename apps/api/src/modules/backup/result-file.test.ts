import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseResultFile } from './result-file';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/backup/${name}`, import.meta.url), 'utf8');

describe('parseResultFile', () => {
  it.each([
    ['success.json', 'success'],
    ['failure-lock_timeout.json', 'failure'],
    ['failure-db_copy_failed.json', 'failure'],
    ['failure-restic_failed.json', 'failure'],
    ['failure-restic_incomplete.json', 'failure'],
    ['failure-unknown.json', 'failure'],
    ['running.json', 'running'],
    ['never-succeeded.json', 'failure'],
    ['future-fields.json', 'success'],
  ])('accepts %s', (name, status) => {
    const parsed = parseResultFile(fixture(name));

    expect(parsed).toMatchObject({ ok: true, file: { version: 1, status } });
  });

  it('reads the dates as instants and keeps the reason of a failure', () => {
    const parsed = parseResultFile(fixture('failure-lock_timeout.json'));

    expect(parsed).toMatchObject({
      ok: true,
      file: {
        startedAt: new Date('2026-01-03T06:00:01Z'),
        finishedAt: new Date('2026-01-03T06:30:02Z'),
        reason: 'lock_timeout',
        exitCode: 1,
        lastSuccessAt: new Date('2026-01-02T06:03:40Z'),
      },
    });
  });

  it('accepts a lastSuccessAt that is null (never had a success)', () => {
    expect(parseResultFile(fixture('never-succeeded.json'))).toMatchObject({
      ok: true,
      file: { lastSuccessAt: null },
    });
  });

  it('keeps a reason it does not know as unknown', () => {
    const text = JSON.stringify({
      ...JSON.parse(fixture('failure-unknown.json')),
      reason: 'disk_on_fire',
    });

    expect(parseResultFile(text)).toMatchObject({ ok: true, file: { reason: 'unknown' } });
  });

  it.each([
    ['broken JSON', 'invalid-broken.txt'],
    ['a version it does not know', 'invalid-version.json'],
    ['a missing field', 'invalid-missing-field.json'],
    ['a finished run without finishedAt', 'invalid-missing-finish.json'],
  ])('refuses %s', (_name, file) => {
    const parsed = parseResultFile(fixture(file));

    expect(parsed.ok).toBe(false);
  });

  it('refuses dates with an offset or that are not dates', () => {
    const base = JSON.parse(fixture('success.json')) as Record<string, unknown>;

    expect(parseResultFile(JSON.stringify({ ...base, startedAt: 'yesterday' })).ok).toBe(false);
    expect(
      parseResultFile(JSON.stringify({ ...base, startedAt: '2026-01-02T03:00:01-03:00' })).ok,
    ).toBe(false);
  });

  it('only lists paths and messages of the problems, never the content', () => {
    const parsed = parseResultFile('{"version":2,"note":"TOPSECRET-VALUE"}');

    expect(parsed.ok).toBe(false);
    expect(JSON.stringify(parsed)).not.toContain('TOPSECRET');
  });
});
