import {
  appendFileSync,
  mkdtempSync,
  rmSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type UserLogSource } from '../../modules/server/players/ports';
import { createUserLogSource, READ_CHUNK_BYTES } from '.';

let dir: string;
let source: UserLogSource;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'dz-user-log-'));
  source = createUserLogSource({ dir });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const file = (name: string) => path.join(dir, name);

function write(name: string, text: string, modified: Date) {
  writeFileSync(file(name), text);
  utimesSync(file(name), modified, modified);
}

describe('createUserLogSource', () => {
  it('says the file is missing when the folder has none, or does not exist', async () => {
    expect(await source.read()).toEqual({ kind: 'missing' });
    rmSync(dir, { recursive: true });
    expect(await source.read()).toEqual({ kind: 'missing' });
  });

  it('reads a file whole the first time', async () => {
    write('05-12_user.txt', 'one\ntwo\n', new Date(1000));

    expect(await source.read()).toEqual({
      kind: 'read',
      restarted: true,
      text: 'one\ntwo\n',
      more: false,
    });
  });

  it('gives out only what was added, and holds the line that is still being written', async () => {
    write('a_user.txt', 'one\ntw', new Date(1000));
    expect(await source.read()).toMatchObject({ text: 'one\n' });

    appendFileSync(file('a_user.txt'), 'o\nthree\n');

    expect(await source.read()).toEqual({
      kind: 'read',
      restarted: false,
      text: 'two\nthree\n',
      more: false,
    });
    expect(await source.read()).toMatchObject({ restarted: false, text: '' });
  });

  it('keeps a multi-byte character whole when the file grows through it', async () => {
    write('a_user.txt', 'Jos', new Date(1000));
    await source.read();
    appendFileSync(file('a_user.txt'), Buffer.from('é\n', 'utf8').subarray(0, 1));
    await source.read();
    appendFileSync(file('a_user.txt'), Buffer.from('é\n', 'utf8').subarray(1));

    expect(await source.read()).toMatchObject({ text: 'José\n' });
  });

  it('starts over when the file got smaller', async () => {
    write('a_user.txt', 'one\ntwo\nthree\n', new Date(1000));
    await source.read();
    truncateSync(file('a_user.txt'), 0);
    appendFileSync(file('a_user.txt'), 'new\n');

    expect(await source.read()).toEqual({
      kind: 'read',
      restarted: true,
      text: 'new\n',
      more: false,
    });
  });

  it('starts over when another file is the newest', async () => {
    write('a_user.txt', 'old\n', new Date(1000));
    await source.read();
    write('b_user.txt', 'fresh\n', new Date(5000));

    expect(await source.read()).toEqual({
      kind: 'read',
      restarted: true,
      text: 'fresh\n',
      more: false,
    });
  });

  it('picks the most recent modification, whatever the names say', async () => {
    write('2026-12-05_20-26_user.txt', 'current\n', new Date(9000));
    write('2026-12-06_01-00_user.txt', 'old\n', new Date(1000));
    write('other.txt', 'not a user log\n', new Date(20000));

    expect(await source.read()).toMatchObject({ text: 'current\n' });
  });

  it('starts over after forget()', async () => {
    write('a_user.txt', 'one\n', new Date(1000));
    await source.read();
    source.forget();

    expect(await source.read()).toMatchObject({ restarted: true, text: 'one\n' });
  });

  it('reads a big file in pieces, each one ending on a line break', async () => {
    const line = `${'x'.repeat(99)}\n`;
    const lines = Math.ceil((READ_CHUNK_BYTES * 2.5) / line.length);
    write('a_user.txt', line.repeat(lines), new Date(1000));

    let text = '';
    let reads = 0;
    for (;;) {
      const result = await source.read();
      if (result.kind !== 'read') throw new Error('expected a read');
      text += result.text;
      reads += 1;
      expect(result.text === '' || result.text.endsWith('\n')).toBe(true);
      if (!result.more) break;
    }

    expect(reads).toBeGreaterThanOrEqual(3);
    expect(text).toBe(line.repeat(lines));
  });

  it('says it cannot read when the folder is not a folder', async () => {
    rmSync(dir, { recursive: true });
    writeFileSync(dir, 'a file where a folder should be');

    expect(await source.read()).toEqual({ kind: 'unreadable' });
    rmSync(dir);
  });
});
