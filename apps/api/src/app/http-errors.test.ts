import { ErrorResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../core/errors/app-error';
import { createCapturedLogger } from '../platform/logger';
import { BODY_LIMIT_BYTES, buildApp } from './http';

const SECRET = 'senha-de-teste-curta';
const CONFIG = { env: 'production', logLevel: 'info' } as const;

const testRoutes: FastifyPluginCallbackZod = (app, _options, done) => {
  app.post(
    '/api/test/login',
    {
      schema: {
        body: z.object({ password: z.string().min(40), modIds: z.array(z.string().min(1)) }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    () => ({ ok: true as const }),
  );

  app.get(
    '/api/test/items/:id',
    { schema: { params: z.object({ id: z.coerce.number().int().positive() }) } },
    (request) => ({ id: request.params.id }),
  );

  app.get('/api/test/conflict', () => {
    throw new AppError('CONFLICT', 'Name already taken', { details: { field: 'name' } });
  });

  app.get('/api/test/locked', () => {
    throw new AppError('WRITES_BLOCKED');
  });

  app.get('/api/test/controller-down', () => {
    throw new AppError('CONTROLLER_UNAVAILABLE');
  });

  app.get('/api/test/boom', () => {
    throw new Error('database password is hunter2');
  });

  app.get(
    '/api/test/mismatch',
    { schema: { response: { 200: z.object({ id: z.number() }) } } },
    () => ({
      id: 'not-a-number' as unknown as number,
    }),
  );

  app.get(
    '/api/test/extra',
    { schema: { response: { 200: z.object({ id: z.number() }) } } },
    () => ({ id: 1, internal: 'must-not-leak' }) as { id: number },
  );

  app.post('/api/test/echo', (request) => ({ size: JSON.stringify(request.body).length }));

  app.get('/api/test/ip', (request) => ({ ip: request.ip }));

  done();
};

function buildTestApp() {
  const captured = createCapturedLogger(CONFIG);
  const app = buildApp({ logger: captured.logger, routes: [testRoutes] });
  return { app, ...captured };
}

function expectErrorBody(body: unknown, code: string) {
  const parsed = ErrorResponse.parse(body);
  expect(parsed.code).toBe(code);
  return parsed;
}

describe('validation errors', () => {
  it('answers 400 in the standard format, with path and kind but not the value sent', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/login',
      payload: { password: SECRET, modIds: ['ok', ''] },
    });

    expect(response.statusCode).toBe(400);
    const body = expectErrorBody(response.json(), 'VALIDATION_ERROR');
    expect(body.details).toEqual([
      { path: 'password', issue: 'too_small' },
      { path: 'modIds.1', issue: 'too_small' },
    ]);
    expect(response.body).not.toContain(SECRET);
    await app.close();
  });

  it('reports a missing body field by its path', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/login',
      payload: { password: 'x'.repeat(40) },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<{ details: unknown }>().details).toEqual([
      { path: 'modIds', issue: 'invalid_type' },
    ]);
    await app.close();
  });

  it('validates params too', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/items/abc' });

    expect(response.statusCode).toBe(400);
    expectErrorBody(response.json(), 'VALIDATION_ERROR');
    await app.close();
  });

  it('answers a body that is not JSON with the same format and nothing from the body', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/login',
      headers: { 'content-type': 'application/json' },
      payload: `{"password": "${SECRET}`,
    });

    expect(response.statusCode).toBe(400);
    expectErrorBody(response.json(), 'VALIDATION_ERROR');
    expect(response.body).not.toContain(SECRET);
    await app.close();
  });

  it('does not log the rejected value', async () => {
    const { app, text } = buildTestApp();

    await app.inject({
      method: 'POST',
      url: '/api/test/login',
      payload: { password: SECRET, modIds: [] },
    });

    expect(text()).not.toContain(SECRET);
    await app.close();
  });
});

describe('unknown routes', () => {
  it('answers 404 in the standard format', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/nope' });

    expect(response.statusCode).toBe(404);
    expectErrorBody(response.json(), 'NOT_FOUND');
    await app.close();
  });

  it('answers 404 for a route outside /api as well', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/index.html' });

    expect(response.statusCode).toBe(404);
    expectErrorBody(response.json(), 'NOT_FOUND');
    await app.close();
  });
});

describe('AppError', () => {
  it('carries its code, status, message and details to the response', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/conflict' });

    expect(response.statusCode).toBe(409);
    expect(expectErrorBody(response.json(), 'CONFLICT')).toMatchObject({
      message: 'Name already taken',
      details: { field: 'name' },
    });
    await app.close();
  });

  it('uses the code as the message when none is given', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/locked' });

    expect(response.statusCode).toBe(423);
    expect(response.json()).toEqual({ code: 'WRITES_BLOCKED', message: 'WRITES_BLOCKED' });
    await app.close();
  });
});

describe('CONTROLLER_UNAVAILABLE', () => {
  it('answers 503 in the standard format', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/controller-down' });

    expect(response.statusCode).toBe(503);
    expectErrorBody(response.json(), 'CONTROLLER_UNAVAILABLE');
    await app.close();
  });
});

describe('unexpected errors', () => {
  it('answers a generic 500 and keeps the full error in the log only', async () => {
    const { app, lines } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/boom' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
    expect(response.body).not.toContain('hunter2');

    const failure = lines().find((line) => line.msg === 'request failed');
    expect(failure).toMatchObject({
      level: 50,
      err: { message: 'database password is hunter2' },
    });
    expect(failure?.err).toHaveProperty('stack');
    await app.close();
  });

  it('treats a response that does not match its schema as a server error', async () => {
    const { app, lines } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/mismatch' });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
    expect(lines().some((line) => line.msg === 'request failed')).toBe(true);
    await app.close();
  });

  it('drops fields the response schema does not declare', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({ method: 'GET', url: '/api/test/extra' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ id: 1 });
    await app.close();
  });
});

describe('CSRF and abuse limits', () => {
  it('refuses text/plain with 415', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/echo',
      headers: { 'content-type': 'text/plain' },
      payload: '{"a":1}',
    });

    expect(response.statusCode).toBe(415);
    expectErrorBody(response.json(), 'UNSUPPORTED_MEDIA_TYPE');
    await app.close();
  });

  it.each(['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x'])(
    'refuses %s with 415',
    async (contentType) => {
      const { app } = buildTestApp();

      const response = await app.inject({
        method: 'POST',
        url: '/api/test/echo',
        headers: { 'content-type': contentType },
        payload: 'a=1',
      });

      expect(response.statusCode).toBe(415);
      expectErrorBody(response.json(), 'UNSUPPORTED_MEDIA_TYPE');
      await app.close();
    },
  );

  it('accepts application/json', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/echo',
      payload: { a: 1 },
    });

    expect(response.statusCode).toBe(200);
    await app.close();
  });

  it('refuses a body above 100 KB with 413', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/echo',
      payload: { data: 'x'.repeat(BODY_LIMIT_BYTES) },
    });

    expect(response.statusCode).toBe(413);
    expectErrorBody(response.json(), 'PAYLOAD_TOO_LARGE');
    await app.close();
  });

  it('accepts a body just under the limit', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'POST',
      url: '/api/test/echo',
      payload: { data: 'x'.repeat(BODY_LIMIT_BYTES - 100) },
    });

    expect(response.statusCode).toBe(200);
    await app.close();
  });

  it('keeps the limit at 100 KB', () => {
    expect(BODY_LIMIT_BYTES).toBe(102_400);
  });
});

describe('trustProxy', () => {
  it('takes the client address from the first proxy hop', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/test/ip',
      remoteAddress: '172.18.0.2',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });

    expect(response.json()).toEqual({ ip: '203.0.113.7' });
    await app.close();
  });

  it('ignores an address the client forged before the proxy', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/test/ip',
      remoteAddress: '172.18.0.2',
      headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.7' },
    });

    expect(response.json()).toEqual({ ip: '203.0.113.7' });
    await app.close();
  });

  it('ignores the header when the connection does not come from the private network', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/test/ip',
      remoteAddress: '198.51.100.50',
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });

    expect(response.json()).toEqual({ ip: '198.51.100.50' });
    await app.close();
  });

  it('uses the socket address when there is no proxy header', async () => {
    const { app } = buildTestApp();

    const response = await app.inject({
      method: 'GET',
      url: '/api/test/ip',
      remoteAddress: '172.18.0.2',
    });

    expect(response.json()).toEqual({ ip: '172.18.0.2' });
    await app.close();
  });
});
