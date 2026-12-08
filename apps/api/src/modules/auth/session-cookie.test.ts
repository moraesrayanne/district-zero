import fastifyCookie from '@fastify/cookie';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  clearSessionCookie,
  readSessionToken,
  SESSION_COOKIE,
  setSessionCookie,
} from './session-cookie';

async function build() {
  const app = Fastify();
  await app.register(fastifyCookie);
  app.get('/set', (_request, reply) => {
    setSessionCookie(reply, { token: 'abc', maxAgeSeconds: 600 });
    return reply.send();
  });
  app.get('/clear', (_request, reply) => {
    clearSessionCookie(reply);
    return reply.send();
  });
  app.get('/read', (request) => ({ token: readSessionToken(request) ?? null }));
  return app;
}

const cookieOf = async (url: string) => {
  const app = await build();
  const response = await app.inject({ method: 'GET', url });
  await app.close();
  return String(response.headers['set-cookie']);
};

const attributes = (header: string) => header.split('; ').map((part) => part.toLowerCase());

describe('the session cookie', () => {
  it('is named with the __Host- prefix', () => {
    expect(SESSION_COOKIE).toBe('__Host-dz_session');
  });

  it('is Secure, HttpOnly, SameSite=Strict, Path=/ and has no Domain', async () => {
    const header = await cookieOf('/set');

    expect(header.startsWith('__Host-dz_session=abc;')).toBe(true);
    expect(attributes(header)).toEqual(
      expect.arrayContaining(['secure', 'httponly', 'samesite=strict', 'path=/', 'max-age=600']),
    );
    expect(header.toLowerCase()).not.toContain('domain');
  });

  it('is cleared with the same attributes and Max-Age=0', async () => {
    const header = await cookieOf('/clear');

    expect(header.startsWith('__Host-dz_session=;')).toBe(true);
    expect(attributes(header)).toEqual(
      expect.arrayContaining(['secure', 'httponly', 'samesite=strict', 'path=/', 'max-age=0']),
    );
  });

  it('is read from the request, and an empty value counts as no cookie', async () => {
    const app = await build();
    const read = (cookie?: string) =>
      app.inject({ url: '/read', headers: cookie === undefined ? {} : { cookie } });

    expect((await read(`${SESSION_COOKIE}=abc`)).json()).toEqual({ token: 'abc' });
    expect((await read(`${SESSION_COOKIE}=`)).json()).toEqual({ token: null });
    expect((await read('outro=abc')).json()).toEqual({ token: null });
    expect((await read()).json()).toEqual({ token: null });
    await app.close();
  });
});
