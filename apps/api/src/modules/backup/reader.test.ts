import {
  copyFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCapturedLogger } from '../../platform/logger';
import { createResultReader } from './reader';

const FIXTURES = new URL('../../../test/fixtures/backup/', import.meta.url);
const fixturePath = (name: string) => new URL(name, FIXTURES);

let runDir: string;
let target: string;
beforeEach(() => {
  runDir = mkdtempSync(path.join(tmpdir(), 'dz-backup-reader-'));
  target = path.join(runDir, 'backup-result.json');
});
afterEach(() => {
  rmSync(runDir, { recursive: true, force: true });
});

function setup() {
  const captured = createCapturedLogger({ env: 'test', logLevel: 'info' });
  return { captured, reader: createResultReader({ runDir, logger: captured.logger }) };
}

describe('createResultReader', () => {
  it('says missing when there is no file', async () => {
    expect(await setup().reader.read()).toEqual({ kind: 'missing' });
  });

  it('reads the file of the contract', async () => {
    copyFileSync(fixturePath('success.json'), target);

    expect(await setup().reader.read()).toMatchObject({
      kind: 'file',
      file: { status: 'success' },
    });
  });

  it('refuses a file with bad content and logs the problems, not the content', async () => {
    writeFileSync(target, '{"version":2,"note":"TOPSECRET-VALUE"}');
    const { reader, captured } = setup();

    const read = await reader.read();

    expect(read).toMatchObject({ kind: 'invalid' });
    expect(captured.text()).toContain('the backup result file was refused');
    expect(captured.text()).not.toContain('TOPSECRET');
  });

  it('refuses a file of 5 KB', async () => {
    writeFileSync(target, JSON.stringify({ version: 1, padding: 'x'.repeat(5 * 1024) }));

    expect(await setup().reader.read()).toMatchObject({ kind: 'invalid' });
  });

  it('refuses a link in place of the file', async ({ skip }) => {
    copyFileSync(fixturePath('success.json'), path.join(runDir, 'real.json'));
    try {
      symlinkSync(path.join(runDir, 'real.json'), target);
    } catch {
      // Windows without the privilege to create links.
      skip();
    }

    expect(await setup().reader.read()).toMatchObject({ kind: 'invalid' });
  });

  it('reads the file again only when its size or modification time changes', async () => {
    copyFileSync(fixturePath('failure-unknown.json'), target);
    const { reader } = setup();
    // Whole seconds, so the time survives being set again on any file system.
    const seconds = 1_800_000_000;
    utimesSync(target, seconds, seconds);
    expect(await reader.read()).toMatchObject({ file: { status: 'failure' } });

    // Same size, same time, different content: not read again.
    const changed = (await import('node:fs'))
      .readFileSync(target, 'utf8')
      .replace('failure', 'success');
    writeFileSync(target, changed.padEnd(statSync(target).size, ' '));
    utimesSync(target, seconds, seconds);
    expect(await reader.read()).toMatchObject({ file: { status: 'failure' } });

    utimesSync(target, seconds, seconds + 5);
    expect(await reader.read()).toMatchObject({ file: { status: 'success' } });
  });
});
