// Run with: node --test deploy/backup/request-wrapper.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const wrapper = path.join(path.dirname(fileURLToPath(import.meta.url)), 'request-wrapper.sh');
const NOW = 1_800_000_000;

let dir;
let runDir;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dz-request-'));
  runDir = path.join(dir, 'run');
  mkdirSync(runDir);
  // Stands in for backup.sh: records its arguments and does nothing else.
  writeFileSync(
    path.join(dir, 'backup.sh'),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${path.join(dir, 'calls')}"\n`,
    { mode: 0o755 },
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const requestFile = () => path.join(runDir, 'backup-request');
const calls = () =>
  existsSync(path.join(dir, 'calls')) ? readFileSync(path.join(dir, 'calls'), 'utf8') : '';

function ask(content = 'request=1\n', ageSeconds = 5) {
  writeFileSync(requestFile(), content);
  utimesSync(requestFile(), NOW - ageSeconds, NOW - ageSeconds);
}

function run(env = {}) {
  const result = spawnSync('bash', [wrapper], {
    encoding: 'utf8',
    env: {
      ...process.env,
      DZ_RUN_DIR: runDir,
      DZ_BACKUP_CMD: path.join(dir, 'backup.sh'),
      DZ_REQUEST_NOW: String(NOW),
      ...env,
    },
  });
  return { status: result.status, stderr: result.stderr };
}

test('without a request, does nothing', () => {
  assert.equal(run().status, 0);
  assert.equal(calls(), '');
});

test('a fresh request runs the backup once, with fixed arguments, and is consumed', () => {
  ask();

  assert.equal(run().status, 0);

  assert.equal(calls(), '--manual\n');
  assert.equal(existsSync(requestFile()), false);
});

test('never reads the content of the request', () => {
  ask('$(touch pwned) ; rm -rf / --no-preserve-root\n');

  assert.equal(run().status, 0);

  assert.equal(calls(), '--manual\n');
  assert.equal(existsSync(path.join(process.cwd(), 'pwned')), false);
});

test('an old request is dropped without running', () => {
  ask('request=1\n', 3600);

  const result = run();

  assert.equal(result.status, 0);
  assert.equal(calls(), '');
  assert.equal(existsSync(requestFile()), false);
  assert.match(result.stderr, /older than 600s/);
});

test('a second request right after the first does not start another backup', () => {
  ask();
  run();
  ask();

  const result = run();

  assert.equal(calls(), '--manual\n');
  assert.equal(existsSync(requestFile()), false);
  assert.match(result.stderr, /less than 300s ago/);
});

test('a request after the minimum gap runs again', () => {
  ask();
  run();
  ask();

  run({ DZ_REQUEST_NOW: String(NOW + 400) });

  assert.equal(calls(), '--manual\n--manual\n');
});

test('a folder in place of the file is moved away, not followed', () => {
  mkdirSync(requestFile());
  writeFileSync(path.join(requestFile(), 'inside'), 'x');

  const result = run();

  assert.equal(result.status, 0);
  assert.equal(calls(), '');
  assert.equal(existsSync(requestFile()), false);
  assert.equal(existsSync(path.join(runDir, 'backup-request.rejected', 'inside')), true);
});

test('a link is moved away and its target is left alone', (t) => {
  const target = path.join(dir, 'outside');
  writeFileSync(target, 'keep');
  try {
    symlinkSync(target, requestFile());
  } catch {
    // Windows without the privilege to make links; the VPS and the CI are Linux.
    t.skip('cannot create a link here');
    return;
  }

  const result = run();

  assert.equal(result.status, 0);
  assert.equal(calls(), '');
  assert.equal(existsSync(requestFile()), false);
  assert.equal(readFileSync(target, 'utf8'), 'keep');
});

test('refuses to start without the fixed command', () => {
  ask();
  const result = spawnSync('bash', [wrapper], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, DZ_RUN_DIR: runDir },
  });

  assert.notEqual(result.status, 0);
  assert.equal(existsSync(requestFile()), true);
});
