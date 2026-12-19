import { describe, expect, it, vi } from 'vitest';
import { createGameBuildSource, STEAMCMD_INFO_URL } from './latest-build';
import { createRecordedGameBuildSource } from './recorded';

const APP_ID = 380870;

function answer(branches: unknown, status = 'success') {
  return { status, data: { [String(APP_ID)]: { depots: { branches } } } };
}

function jsonResponse(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), init);
}

function source(fetcher: typeof fetch, options: { maxBytes?: number; timeoutMs?: number } = {}) {
  return createGameBuildSource({ fetch: fetcher, ...options });
}

const good = answer({
  public: { buildid: '1000009' },
  'example-branch': { buildid: '1000002', description: 'Synthetic' },
});

describe('the request', () => {
  it('carries only the number of the app: no key, no cookie, no query and no body', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse(good)));

    await source(fetcher).latestBuildId(APP_ID, 'example-branch');

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(`${STEAMCMD_INFO_URL}/${APP_ID}`);
    expect(url).toBe('https://api.steamcmd.net/v1/info/380870');
    expect(init?.method).toBeUndefined();
    expect(init?.body).toBeUndefined();
    expect(init?.headers).toEqual({ accept: 'application/json', 'user-agent': 'district-zero' });
  });
});

describe('the answer', () => {
  it('gives the build of the branch asked for', async () => {
    const fetcher = () => Promise.resolve(jsonResponse(good));

    expect(await source(fetcher).latestBuildId(APP_ID, 'example-branch')).toBe('1000002');
    expect(await source(fetcher).latestBuildId(APP_ID, 'public')).toBe('1000009');
  });

  it('gives null for a branch that is not in the answer, or has no build', async () => {
    const noBuild = answer({ locked: { description: 'with a password' } });

    expect(
      await source(() => Promise.resolve(jsonResponse(good))).latestBuildId(APP_ID, 'locked'),
    ).toBeNull();
    expect(
      await source(() => Promise.resolve(jsonResponse(noBuild))).latestBuildId(APP_ID, 'locked'),
    ).toBeNull();
    expect(
      await source(() => Promise.resolve(jsonResponse(good))).latestBuildId(APP_ID, '__proto__'),
    ).toBeNull();
  });

  it.each([
    ['a status of error', jsonResponse(answer({}, 'failure'))],
    ['a build that is not made of digits', jsonResponse(answer({ public: { buildid: 'abc' } }))],
    ['a build that is a number', jsonResponse(answer({ public: { buildid: 12 } }))],
    ['a body that is not JSON', new Response('<html>')],
    ['an answer without data', jsonResponse({ status: 'success' })],
    ['an HTTP error', jsonResponse(good, { status: 503 })],
  ])('fails with %s', async (_name, response) => {
    await expect(
      source(() => Promise.resolve(response)).latestBuildId(APP_ID, 'public'),
    ).rejects.toThrow();
  });

  it('fails when the answer is bigger than the limit, without reading it all', async () => {
    const pull = vi.fn();
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pull();
        sent += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });

    await expect(
      source(() => Promise.resolve(new Response(body)), { maxBytes: 4096 }).latestBuildId(
        APP_ID,
        'public',
      ),
    ).rejects.toThrow('too big');
    expect(sent).toBeLessThan(20);
  });

  it('fails when the source does not answer in time', async () => {
    const hang: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });

    await expect(source(hang, { timeoutMs: 20 }).latestBuildId(APP_ID, 'public')).rejects.toThrow();
  });

  it('never repeats the answer in the error', async () => {
    const secret = 'SECRET-IN-THE-BODY';

    const error = await source(() => Promise.resolve(new Response(secret)))
      .latestBuildId(APP_ID, 'public')
      .catch((caught: unknown) => caught);

    expect(String((error as Error).message)).not.toContain(secret);
  });
});

describe('the recorded answer', () => {
  it('answers from the file, with no network', async () => {
    const recorded = createRecordedGameBuildSource();

    expect(await recorded.latestBuildId(APP_ID, 'example-branch')).toBe('1000002');
    expect(await recorded.latestBuildId(APP_ID, 'unknown')).toBeNull();
  });
});
