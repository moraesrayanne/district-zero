import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config';
import { DATABASE_FILE } from '../platform/db';
import { createCliContext } from './context';
import { createScriptedPrompter } from './test-prompt';
import { createMemoryOutput } from './test-output';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'dz-cli-ctx-'));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function configOf() {
  const result = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'warn', DZ_DATA_DIR: dataDir });
  if (!result.ok) throw new Error(result.problems.join('; '));
  return result.config;
}

describe('createCliContext', () => {
  it('opens the migrated database in the data folder and closes it', () => {
    const lines: string[] = [];
    const logDestination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });

    const session = createCliContext(configOf(), {
      output: createMemoryOutput(),
      prompt: createScriptedPrompter(),
      version: '9.9.9',
      logDestination,
      warnings: ['DZ_X: variável desconhecida'],
    });

    expect(existsSync(path.join(dataDir, DATABASE_FILE))).toBe(true);
    expect(session.context.version).toBe('9.9.9');
    expect(session.context.db.$client.prepare('SELECT 1 AS one').get()).toEqual({ one: 1 });
    expect(lines.join('')).toContain('variável desconhecida');

    session.close();
    expect(() => session.context.db.$client.prepare('SELECT 1')).toThrow();
  });
});
