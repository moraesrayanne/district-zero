// Run with: node --test deploy/backup/history.test.mjs (the CI `docker` job does it).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const library = path.join(here, 'history.sh');
const samples = path.join(here, '..', '..', 'apps', 'api', 'test', 'fixtures', 'backup', 'history');

let dir;
before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dz-history-'));
});
after(() => rmSync(dir, { recursive: true, force: true }));

const file = (name) => path.join(dir, name);
const lines = (name) => readFileSync(file(name), 'utf8').split('\n').filter(Boolean);

// Runs a snippet of bash with the library loaded; the arguments become $1, $2...
function bash(snippet, { input = '', env = {}, args = [] } = {}) {
  const result = spawnSync('bash', ['-c', `source "${library}"\n${snippet}`, 'test', ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('rebuilds the sample history byte by byte from the functions', () => {
  const target = file('built.jsonl');
  const run = bash(
    `f=$1
dz_history_append "$f" success 2026-01-02T06:00:01Z 2026-01-02T06:03:40Z ab12cd34 2469606195
dz_history_append "$f" failure 2026-01-03T06:00:01Z 2026-01-03T06:30:02Z lock_timeout 1
dz_history_append "$f" success 2026-01-04T06:00:02Z 2026-01-04T06:04:11Z ef56ab78 2483178496`,
    { args: [target] },
  );

  assert.equal(run.status, 0, run.stderr);
  assert.equal(
    readFileSync(target, 'utf8'),
    readFileSync(path.join(samples, 'valid.jsonl'), 'utf8'),
  );
});

test('writes the manual origin and leaves out what is unknown', () => {
  const target = file('manual.jsonl');
  bash(
    `dz_history_append "$1" success 2026-01-05T15:20:10Z 2026-01-05T15:24:00Z - - manual
dz_history_append "$1" failure 2026-01-05T16:00:00Z 2026-01-05T16:00:05Z restic_failed -`,
    { args: [target] },
  );

  const [success, failure] = lines('manual.jsonl').map((line) => JSON.parse(line));
  assert.deepEqual(success, {
    version: 1,
    status: 'success',
    startedAt: '2026-01-05T15:20:10Z',
    finishedAt: '2026-01-05T15:24:00Z',
    origin: 'manual',
  });
  assert.deepEqual(failure, {
    version: 1,
    status: 'failure',
    startedAt: '2026-01-05T16:00:00Z',
    finishedAt: '2026-01-05T16:00:05Z',
    reason: 'restic_failed',
  });
});

test('nothing but fixed values reaches the line', () => {
  const target = file('hostile.jsonl');
  const run = bash(
    `dz_history_append "$1" success 2026-01-06T06:00:00Z 2026-01-06T06:01:00Z 'ab"},{"x":"y' '12; rm -rf /'
dz_history_append "$1" failure 2026-01-06T07:00:00Z 2026-01-06T07:01:00Z 'Fatal: unable to open repository' 1`,
    { args: [target] },
  );

  assert.equal(run.status, 0, run.stderr);
  const [success, failure] = lines('hostile.jsonl').map((line) => JSON.parse(line));
  assert.deepEqual(Object.keys(success), ['version', 'status', 'startedAt', 'finishedAt']);
  assert.equal(failure.reason, 'unknown');
  assert.equal(failure.exitCode, 1);
});

test('refuses a bad instant, a bad status and a bad origin without writing', () => {
  const target = file('refused.jsonl');
  for (const call of [
    'dz_history_append "$1" success 2026-01-06 2026-01-06T06:01:00Z ab12cd34 1',
    'dz_history_append "$1" running 2026-01-06T06:00:00Z 2026-01-06T06:01:00Z ab12cd34 1',
    'dz_history_append "$1" success 2026-01-06T06:00:00Z 2026-01-06T06:01:00Z ab12cd34 1 other',
  ]) {
    assert.notEqual(bash(call, { args: [target] }).status, 0, call);
  }
  assert.ok(!readdirSync(dir).includes('refused.jsonl'));
});

test('marks only the snapshots the repository no longer has', () => {
  const target = file('mark.jsonl');
  copyFileSync(path.join(samples, 'valid.jsonl'), target);

  const run = bash('dz_history_mark_removed "$1"', { args: [target], input: 'ef56ab78\n' });

  assert.equal(run.status, 0, run.stderr);
  const [first, failure, last] = lines('mark.jsonl').map((line) => JSON.parse(line));
  assert.equal(first.removed, true);
  assert.equal(failure.removed, undefined);
  assert.equal(last.removed, undefined);

  bash('dz_history_mark_removed "$1"', { args: [target], input: 'ef56ab78\n' });
  assert.equal(lines('mark.jsonl')[0].match(/removed/g).length, 1);
});

test('does not touch the file when the listing of snapshots is empty', () => {
  const target = file('empty-listing.jsonl');
  copyFileSync(path.join(samples, 'valid.jsonl'), target);

  const run = bash('dz_history_mark_removed "$1"', { args: [target], input: '' });

  assert.notEqual(run.status, 0);
  assert.equal(
    readFileSync(target, 'utf8'),
    readFileSync(path.join(samples, 'valid.jsonl'), 'utf8'),
  );
});

test('cuts the lines older than the cutoff and keeps what it does not understand', () => {
  const target = file('trim.jsonl');
  writeFileSync(
    target,
    `${readFileSync(path.join(samples, 'valid.jsonl'), 'utf8')}not even json\n`,
  );

  const run = bash('dz_history_trim "$1" 2026-01-03T00:00:00Z', { args: [target] });

  assert.equal(run.status, 0, run.stderr);
  const kept = lines('trim.jsonl');
  assert.equal(kept.length, 3);
  assert.ok(kept[0].includes('2026-01-03T06:00:01Z'));
  assert.equal(kept[2], 'not even json');
});

test('rewriting leaves no temporary file behind', () => {
  const folder = mkdtempSync(path.join(dir, 'rewrite-'));
  const target = path.join(folder, 'backup-history.jsonl');
  copyFileSync(path.join(samples, 'valid.jsonl'), target);

  bash('dz_history_trim "$1" 2026-01-04T00:00:00Z', { args: [target] });

  assert.deepEqual(readdirSync(folder), ['backup-history.jsonl']);
});

test('a missing file is nothing to trim or mark', () => {
  const target = file('does-not-exist.jsonl');

  assert.equal(bash('dz_history_trim "$1" 2026-01-04T00:00:00Z', { args: [target] }).status, 0);
  assert.equal(
    bash('dz_history_mark_removed "$1"', { args: [target], input: 'ab12cd34\n' }).status,
    0,
  );
});

test('computes the cutoff from the clock it is given', () => {
  const run = bash('dz_history_cutoff 90', { env: { DZ_HISTORY_NOW: '1767225600' } });

  // 2026-01-01T00:00:00Z minus 90 days.
  assert.equal(run.stdout.trim(), '2025-10-03T00:00:00Z');
  assert.notEqual(bash('dz_history_cutoff "ninety"').status, 0);
});

test('reads the size and the snapshot from the summary of restic', () => {
  const summary = [
    '{"message_type":"status","percent_done":0.5,"total_bytes":4000,"bytes_done":2000}',
    '{"message_type":"summary","files_new":1,"total_bytes_processed":2469606195,"snapshot_id":"ab12cd34ef56ab78ab12cd34ef56ab78ab12cd34ef56ab78ab12cd34ef56ab78"}',
  ].join('\n');

  assert.equal(
    bash('dz_history_size_from_summary', { input: summary }).stdout.trim(),
    '2469606195',
  );
  assert.equal(
    bash('dz_history_snapshot_from_summary', { input: summary }).stdout.trim(),
    'ab12cd34',
  );
  assert.equal(
    bash('dz_history_size_from_summary', { input: 'Fatal: no summary' }).stdout.trim(),
    '',
  );
});
