import { describe, expect, it } from 'vitest';

import { createLogger } from './logger';

function collect(level: Parameters<typeof createLogger>[0]) {
  const lines: string[] = [];
  const logger = createLogger(level, (line) => void lines.push(line));
  return { logger, lines };
}

describe('createLogger', () => {
  it('writes one JSON line per event with the fixed fields', () => {
    const { logger, lines } = collect('info');

    logger.info('hello', { route: 'GET /state' });

    expect(lines).toHaveLength(1);
    expect(lines[0]?.endsWith('\n')).toBe(true);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      level: 'info',
      service: 'controller',
      msg: 'hello',
      route: 'GET /state',
    });
  });

  it('does not let a field overwrite the fixed ones', () => {
    const { logger, lines } = collect('info');

    logger.info('real', { msg: 'fake', level: 'debug', service: 'other' });

    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      level: 'info',
      msg: 'real',
      service: 'controller',
    });
  });

  it('drops events below the level', () => {
    const { logger, lines } = collect('warn');

    logger.debug('a');
    logger.info('b');
    logger.warn('c');
    logger.error('d');

    expect(lines.map((line) => (JSON.parse(line) as { msg: string }).msg)).toEqual(['c', 'd']);
  });

  it('writes nothing when silent', () => {
    const { logger, lines } = collect('silent');

    logger.error('x');

    expect(lines).toEqual([]);
  });
});
