import { describe, expect, it } from 'vitest';

import { loadConfig } from './config';
import { TEST_SECRET } from './test-support/constants';

describe('loadConfig', () => {
  it('applies the defaults', () => {
    const result = loadConfig({ DZ_CONTROLLER_SECRET: TEST_SECRET });

    expect(result).toEqual({
      ok: true,
      config: { host: '0.0.0.0', port: 3001, logLevel: 'info', secret: TEST_SECRET },
    });
  });

  it('reads host, port and log level', () => {
    const result = loadConfig({
      HOST: '127.0.0.1',
      PORT: '4000',
      LOG_LEVEL: 'debug',
      DZ_CONTROLLER_SECRET: TEST_SECRET,
    });

    expect(result).toMatchObject({
      ok: true,
      config: { host: '127.0.0.1', port: 4000, logLevel: 'debug' },
    });
  });

  it('names the missing secret', () => {
    const result = loadConfig({});

    expect(result).toEqual({ ok: false, problems: ['DZ_CONTROLLER_SECRET: obrigatória'] });
  });

  it('treats a blank secret as missing', () => {
    const result = loadConfig({ DZ_CONTROLLER_SECRET: '   ' });

    expect(result).toEqual({ ok: false, problems: ['DZ_CONTROLLER_SECRET: obrigatória'] });
  });

  it('refuses a short secret without printing it', () => {
    const short = 'short-but-recognizable-value';
    const result = loadConfig({ DZ_CONTROLLER_SECRET: short });

    expect(result.ok).toBe(false);
    const text = JSON.stringify(result);
    expect(text).toContain('DZ_CONTROLLER_SECRET');
    expect(text).toContain('32');
    expect(text).not.toContain(short);
  });

  it.each(['abc', '0', '65536', '-1', '1.5', '3001abc'])('refuses PORT=%s by name only', (port) => {
    const result = loadConfig({ PORT: port, DZ_CONTROLLER_SECRET: TEST_SECRET });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatch(/^PORT: /);
    expect(result.problems[0]).not.toContain(port);
  });

  it('refuses an unknown log level and lists the valid ones', () => {
    const result = loadConfig({ LOG_LEVEL: 'verbose', DZ_CONTROLLER_SECRET: TEST_SECRET });

    expect(result).toEqual({
      ok: false,
      problems: ['LOG_LEVEL: valor inválido; use um de: debug, info, warn, error, silent'],
    });
  });

  it('reports every problem at once', () => {
    const result = loadConfig({ PORT: 'x', LOG_LEVEL: 'y' });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems.map((problem) => problem.split(':')[0])).toEqual([
      'PORT',
      'LOG_LEVEL',
      'DZ_CONTROLLER_SECRET',
    ]);
  });
});
