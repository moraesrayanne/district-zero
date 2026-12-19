import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createCapturedLogger } from './capture';
import { CENSOR, REDACT_PATHS } from './redaction';

const SENSITIVE_VALUE = 'senha-de-teste-123';

const capture = (logLevel: 'info' | 'silent' | 'debug' = 'info') =>
  createCapturedLogger({ env: 'production', logLevel });

describe('createLogger', () => {
  it('writes one JSON line per event with only the service as base', () => {
    const { logger, text, lines } = capture();

    logger.info({ requestCount: 2 }, 'first');
    logger.warn('second');

    expect(text().trimEnd().split('\n')).toHaveLength(2);
    expect(lines()[0]).toMatchObject({ service: 'api', requestCount: 2, msg: 'first' });
    expect(lines()[0]).not.toHaveProperty('pid');
    expect(lines()[0]).not.toHaveProperty('hostname');
  });

  it('honours the configured level, including silent', () => {
    const info = capture('info');
    info.logger.debug('hidden');
    const silent = capture('silent');
    silent.logger.error('hidden');

    expect(info.text()).toBe('');
    expect(silent.text()).toBe('');
  });

  it('adds the component to the lines of a child', () => {
    const { logger, lines } = capture();

    logger.child({ component: 'supervisor' }).info('tick');

    expect(lines()[0]).toMatchObject({ component: 'supervisor', service: 'api' });
  });
});

describe('redaction', () => {
  it.each([
    'password',
    'currentPassword',
    'newPassword',
    'temporaryPassword',
    'code',
    'totp',
    'secret',
    'token',
    'content',
    'ini',
    'DZ_CONTROLLER_SECRET',
    'DZ_TOTP_KEY',
    'totpKey',
    'otpauthUri',
    'key',
    'apiKey',
    'DZ_STEAM_API_KEY',
  ])('hides %s at the top level and at every nesting depth', (key) => {
    const { logger, text } = capture();

    logger.info({ [key]: SENSITIVE_VALUE }, 'top');
    logger.info({ body: { [key]: SENSITIVE_VALUE } }, 'one');
    logger.info({ config: { controller: { [key]: SENSITIVE_VALUE } } }, 'two');
    logger.info({ err: { details: { [key]: SENSITIVE_VALUE } } }, 'error details');
    logger.info({ a: { b: { c: { [key]: SENSITIVE_VALUE } } } }, 'three');

    expect(text()).not.toContain(SENSITIVE_VALUE);
    expect(text().split(CENSOR)).toHaveLength(6);
  });

  it('drops the headers of requests and responses through the serializers', () => {
    const { logger, text } = capture();

    logger.info({ req: { headers: { cookie: SENSITIVE_VALUE, authorization: SENSITIVE_VALUE } } });
    logger.info({ res: { headers: { 'set-cookie': SENSITIVE_VALUE } } });

    expect(text()).not.toContain(SENSITIVE_VALUE);
  });

  it('also redacts the header paths when no serializer is in the way', () => {
    const lines: string[] = [];
    const logger = pino(
      { redact: { paths: REDACT_PATHS, censor: CENSOR } },
      { write: (line: string) => void lines.push(line) },
    );

    logger.info({
      req: { headers: { cookie: SENSITIVE_VALUE, authorization: SENSITIVE_VALUE } },
      res: { headers: { 'set-cookie': SENSITIVE_VALUE } },
    });

    expect(lines.join('')).not.toContain(SENSITIVE_VALUE);
    expect(lines.join('').split(CENSOR)).toHaveLength(4);
  });

  it('hides sensitive keys inside the details of a logged error', () => {
    const { logger, text } = capture();
    const error = Object.assign(new Error('rejected'), { details: { password: SENSITIVE_VALUE } });

    logger.error(error);

    expect(text()).toContain('rejected');
    expect(text()).not.toContain(SENSITIVE_VALUE);
  });

  it('keeps the keys that are not sensitive', () => {
    const { logger, lines } = capture();

    logger.info({ user: { name: 'visible', roles: ['admin'] } }, 'ok');

    expect(lines()[0]).toMatchObject({ user: { name: 'visible', roles: ['admin'] } });
  });
});
