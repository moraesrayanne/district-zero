import { describe, expect, it } from 'vitest';

import { loadConfig } from './config';
import { TEST_CONTAINER, TEST_SECRET } from './test-support/constants';

const REQUIRED = { DZ_CONTROLLER_SECRET: TEST_SECRET, DZ_GAME_CONTAINER: TEST_CONTAINER };

describe('loadConfig', () => {
  it('applies the defaults', () => {
    const result = loadConfig(REQUIRED);

    expect(result).toEqual({
      ok: true,
      config: {
        host: '0.0.0.0',
        port: 3001,
        logLevel: 'info',
        secret: TEST_SECRET,
        gameContainer: TEST_CONTAINER,
        dockerSocket: '/var/run/docker.sock',
      },
    });
  });

  it('reads host, port, log level and the Docker socket', () => {
    const result = loadConfig({
      ...REQUIRED,
      HOST: '127.0.0.1',
      PORT: '4000',
      LOG_LEVEL: 'debug',
      DZ_DOCKER_SOCKET: '/tmp/docker-test.sock',
    });

    expect(result).toMatchObject({
      ok: true,
      config: {
        host: '127.0.0.1',
        port: 4000,
        logLevel: 'debug',
        dockerSocket: '/tmp/docker-test.sock',
      },
    });
  });

  it('names the missing variables', () => {
    const result = loadConfig({});

    expect(result).toEqual({
      ok: false,
      problems: ['DZ_CONTROLLER_SECRET: obrigatória', 'DZ_GAME_CONTAINER: obrigatória'],
    });
  });

  it('treats a blank secret as missing', () => {
    const result = loadConfig({ ...REQUIRED, DZ_CONTROLLER_SECRET: '   ' });

    expect(result).toEqual({ ok: false, problems: ['DZ_CONTROLLER_SECRET: obrigatória'] });
  });

  it('refuses a short secret without printing it', () => {
    const short = 'short-but-recognizable-value';
    const result = loadConfig({ ...REQUIRED, DZ_CONTROLLER_SECRET: short });

    expect(result.ok).toBe(false);
    const text = JSON.stringify(result);
    expect(text).toContain('DZ_CONTROLLER_SECRET');
    expect(text).toContain('32');
    expect(text).not.toContain(short);
  });

  it.each(['abc', '0', '65536', '-1', '1.5', '3001abc'])('refuses PORT=%s by name only', (port) => {
    const result = loadConfig({ ...REQUIRED, PORT: port });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatch(/^PORT: /);
    expect(result.problems[0]).not.toContain(port);
  });

  it('refuses an unknown log level and lists the valid ones', () => {
    const result = loadConfig({ ...REQUIRED, LOG_LEVEL: 'verbose' });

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
      'DZ_GAME_CONTAINER',
    ]);
  });

  describe('DZ_GAME_CONTAINER', () => {
    it.each(['district-zero', 'a', 'Game_1.beta-2', 'a'.repeat(63)])('accepts %s', (name) => {
      const result = loadConfig({ ...REQUIRED, DZ_GAME_CONTAINER: name });

      expect(result).toMatchObject({ ok: true, config: { gameContainer: name } });
    });

    it.each([
      'dz/game',
      '../game',
      '..',
      'dz game',
      '-game',
      '.game',
      '_game',
      'game\n',
      'jogo-ç',
      'a'.repeat(64),
    ])('refuses %j by name only', (name) => {
      const result = loadConfig({ ...REQUIRED, DZ_GAME_CONTAINER: name });

      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.problems).toHaveLength(1);
      expect(result.problems[0]).toMatch(/^DZ_GAME_CONTAINER: /);
      expect(result.problems[0]).not.toContain(name);
    });

    it('refuses an empty name as missing', () => {
      const result = loadConfig({ ...REQUIRED, DZ_GAME_CONTAINER: '' });

      expect(result).toEqual({ ok: false, problems: ['DZ_GAME_CONTAINER: obrigatória'] });
    });
  });
});
