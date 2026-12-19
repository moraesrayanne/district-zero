import assert from 'node:assert/strict';
import { test } from 'node:test';
import lint from '@commitlint/lint';
import load from '@commitlint/load';
import config from './commitlint.config.js';

// `load` resolves `extends`, so the rules are the ones the check of the PR title really uses.
const loaded = await load(config);
const check = (message) => lint(message, loaded.rules, { ignores: loaded.ignores });

test('accepts the titles that Dependabot writes', async () => {
  const titles = [
    'build(deps): Bump the prod-minor-patch group across 1 directory with 5 updates',
    'build(deps-dev): Bump typescript from 6.0.3 to 7.0.2',
  ];
  for (const title of titles) assert.equal((await check(title)).valid, true, title);
});

test('still refuses a capital letter in any other title', async () => {
  const titles = [
    'feat: Add the button',
    'build: Bump something by hand',
    'build(deps): Update the lockfile',
    'chore(deps): Bump a package',
  ];
  for (const title of titles) assert.equal((await check(title)).valid, false, title);
});

test('still accepts a regular title', async () => {
  assert.equal((await check('feat: add the button')).valid, true);
});
