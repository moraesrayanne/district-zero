import { HealthResponse } from '@dz/shared';
import { describe, expect, it } from 'vitest';
import { createCapturedLogger } from '../platform/logger';
import { buildApp } from './http';

const SENSITIVE_VALUES = {
  cookie: 'sessao-de-teste-abc',
  authorization: 'Bearer token-de-teste-xyz',
  password: 'senha-de-teste-123',
  setCookie: 'sessao-nova-de-teste-def',
  query: 'busca-de-teste-ghi',
};

function buildCapturedApp(logLevel: 'info' | 'debug' = 'info') {
  const captured = createCapturedLogger({ env: 'production', logLevel });
  const app = buildApp({ logger: captured.logger });

  app.post('/api/echo', (request, reply) => {
    request.log.info({ body: request.body }, 'echo received');
    return reply.header('set-cookie', `sid=${SENSITIVE_VALUES.setCookie}`).send({ ok: true });
  });

  return { app, ...captured };
}

describe('GET /api/health', () => {
  it('answers 200 with the HealthResponse shape', async () => {
    const app = buildApp();

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(HealthResponse.safeParse(response.json()).success).toBe(true);
    await app.close();
  });

  it('is not logged at info level', async () => {
    const { app, text } = buildCapturedApp('info');

    await app.inject({ method: 'GET', url: '/api/health' });

    expect(text()).toBe('');
    await app.close();
  });

  it('is logged at debug level', async () => {
    const { app, lines } = buildCapturedApp('debug');

    await app.inject({ method: 'GET', url: '/api/health' });

    expect(lines().map((line) => line.msg)).toEqual(['incoming request', 'request completed']);
    await app.close();
  });
});

describe('request logging', () => {
  it('logs the other routes at info level with method, route, id and status only', async () => {
    const { app, lines } = buildCapturedApp();

    await app.inject({ method: 'POST', url: '/api/echo?q=x', payload: {} });

    const [incoming, , completed] = lines();
    expect(incoming).toMatchObject({
      msg: 'incoming request',
      req: { method: 'POST', route: '/api/echo' },
    });
    expect(incoming?.req).toHaveProperty('id');
    expect(incoming?.req).not.toHaveProperty('headers');
    expect(completed).toMatchObject({ msg: 'request completed', res: { statusCode: 200 } });
    await app.close();
  });

  it('does not put the query string in the not-found message', async () => {
    const { app, text } = buildCapturedApp();

    await app.inject({ method: 'GET', url: `/missing?search=${SENSITIVE_VALUES.query}` });

    expect(text()).toContain('Route GET:/missing not found');
    expect(text()).not.toContain(SENSITIVE_VALUES.query);
    await app.close();
  });

  it('never writes cookies, credentials, bodies, queries or set-cookie values', async () => {
    const { app, text } = buildCapturedApp();

    const response = await app.inject({
      method: 'POST',
      url: `/api/echo?search=${SENSITIVE_VALUES.query}`,
      headers: {
        cookie: `sid=${SENSITIVE_VALUES.cookie}`,
        authorization: SENSITIVE_VALUES.authorization,
      },
      payload: { password: SENSITIVE_VALUES.password, nested: { newPassword: 'outra-de-teste' } },
    });

    expect(response.headers['set-cookie']).toContain(SENSITIVE_VALUES.setCookie);
    expect(text()).toContain('echo received');
    for (const value of [...Object.values(SENSITIVE_VALUES), 'outra-de-teste']) {
      expect(text()).not.toContain(value);
    }
    await app.close();
  });

  it('uses the same logger instance for the server and the rest of the process', async () => {
    const { app, logger, lines } = buildCapturedApp();

    logger.info('from outside');
    await app.inject({ method: 'POST', url: '/api/echo', payload: {} });

    expect(app.log).toBeDefined();
    expect(lines().every((line) => line.service === 'api')).toBe(true);
    expect(lines().map((line) => line.msg)).toContain('from outside');
    await app.close();
  });
});
