import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { apiRequest, del, get, post, put, REQUEST_TIMEOUT_MS } from './client';
import { ApiError, ERROR_MESSAGES } from './errors';

const Item = z.object({ id: z.number(), name: z.string() });
const Credentials = z.object({ user: z.string(), password: z.string() });

const fetchMock = vi.fn<typeof fetch>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
  return { url, init: init ?? {}, headers: new Headers(init?.headers) };
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('apiRequest success', () => {
  it('returns the typed data of a GET without body or CSRF header', async () => {
    fetchMock.mockResolvedValue(json({ id: 1, name: 'one' }));

    const item: z.infer<typeof Item> = await get('/api/items/1', { response: Item });

    expect(item).toEqual({ id: 1, name: 'one' });
    const { url, init, headers } = lastCall();
    expect(url).toBe('/api/items/1');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.credentials).toBe('same-origin');
    expect(headers.get('Accept')).toBe('application/json');
    expect(headers.has(CSRF_HEADER)).toBe(false);
    expect(headers.has('Content-Type')).toBe(false);
  });

  it.each([
    ['POST', post],
    ['PUT', put],
    ['DELETE', del],
  ] as const)('%s sends JSON and the CSRF header', async (method, send) => {
    fetchMock.mockResolvedValue(json({ id: 2, name: 'two' }));

    await send('/api/items', {
      request: Credentials,
      body: { user: 'u', password: 'fake-password' },
      response: Item,
    });

    const { init, headers } = lastCall();
    expect(init.method).toBe(method);
    expect(init.body).toBe(JSON.stringify({ user: 'u', password: 'fake-password' }));
    expect(headers.get(CSRF_HEADER)).toBe(CSRF_HEADER_VALUE);
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('sends the CSRF header on a write without body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await apiRequest({ method: 'POST', path: '/api/logout', response: z.void() });

    expect(lastCall().headers.get(CSRF_HEADER)).toBe(CSRF_HEADER_VALUE);
    expect(lastCall().headers.has('Content-Type')).toBe(false);
  });

  it('accepts a 204 when the response schema is empty', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(del('/api/items/1', { response: z.void() })).resolves.toBeUndefined();
  });

  it('gives the request a timeout', async () => {
    fetchMock.mockResolvedValue(json({ id: 1, name: 'one' }));

    await get('/api/items/1', { response: Item });

    expect(lastCall().init.signal).toBeInstanceOf(AbortSignal);
    expect(REQUEST_TIMEOUT_MS).toBe(15_000);
  });
});

describe('apiRequest errors', () => {
  it('turns a 400 VALIDATION_ERROR into an ApiError with details and pt-BR text', async () => {
    const details = [{ path: 'password', issue: 'too_small' }];
    fetchMock.mockResolvedValue(
      json({ code: 'VALIDATION_ERROR', message: 'Request validation failed', details }, 400),
    );

    const error = await get('/api/items', { response: Item }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', details });
    expect((error as ApiError).message).toBe(ERROR_MESSAGES.VALIDATION_ERROR);
  });

  it('turns a 401 into UNAUTHORIZED', async () => {
    fetchMock.mockResolvedValue(json({ code: 'UNAUTHORIZED', message: 'Sign in' }, 401));

    await expect(get('/api/items', { response: Item })).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('turns a 502 with HTML into SERVICE_UNAVAILABLE', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));

    await expect(get('/api/items', { response: Item })).rejects.toMatchObject({
      status: 502,
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('turns a 200 that is not JSON into SERVICE_UNAVAILABLE', async () => {
    fetchMock.mockResolvedValue(new Response('<html>login</html>', { status: 200 }));

    await expect(get('/api/items', { response: Item })).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('turns a network failure into NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(get('/api/items', { response: Item })).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('turns a timeout into NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

    await expect(get('/api/items', { response: Item })).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
  });

  it('lets a cancellation by the caller through untouched', async () => {
    const controller = new AbortController();
    const abort = new DOMException('cancelled', 'AbortError');
    fetchMock.mockImplementation(() => {
      controller.abort(abort);
      return Promise.reject(abort);
    });

    await expect(get('/api/items', { response: Item, signal: controller.signal })).rejects.toBe(
      abort,
    );
  });

  it('never keeps the request body in the error', async () => {
    fetchMock.mockResolvedValue(json({ code: 'UNAUTHORIZED', message: 'x' }, 401));

    const error = await post('/api/login', {
      request: Credentials,
      body: { user: 'u', password: 'fake-password' },
      response: Item,
    }).catch((e: unknown) => e as ApiError);

    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('fake-password');
  });

  it.each(['https://example.com/api', '//example.com/api', 'api/items'])(
    'refuses the path %s',
    async (path) => {
      await expect(get(path, { response: Item })).rejects.toThrow(/single "\/"/);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});

describe('response validation', () => {
  it('throws with the field path when a success does not match the schema in test mode', async () => {
    fetchMock.mockResolvedValue(json({ id: 'not-a-number', name: 'one' }));

    await expect(get('/api/items/1', { response: Item })).rejects.toThrow(
      /GET \/api\/items\/1.*id:/,
    );
  });

  it('throws when the body does not match the request schema', async () => {
    await expect(
      post('/api/login', {
        request: Credentials,
        body: { user: 'u' } as never,
        response: Item,
      }),
    ).rejects.toThrow(/password/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips validation outside development and tests', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');
    fetchMock.mockResolvedValue(json({ id: 'not-a-number' }));

    await expect(get('/api/items/1', { response: Item })).resolves.toEqual({ id: 'not-a-number' });
  });
});
