import { http, HttpResponse, delay } from 'msw';
import { describe, expect, it } from 'vitest';
import { FAKE_STEAM_KEY, useSteamServer } from '../../../test/msw/steam';
import { createSteamWorkshop, STEAM_API_URL } from './workshop';

const { server, calls } = useSteamServer();
const workshop = () => createSteamWorkshop({ apiKey: FAKE_STEAM_KEY });
const QUERY = { q: '', sort: 'relevance', page: 1, perPage: 20 } as const;

async function failureOf(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    return error as { code: string; message: string; details?: unknown };
  }
  throw new Error('Expected a failure');
}

describe('details', () => {
  it('gives the item with its description and the titles of what it requires', async () => {
    const item = await workshop().details('1000000001');

    expect(item).toMatchObject({
      workshopId: '1000000001',
      title: 'Example Vehicle Pack',
      subscriptions: 1234,
      updatedAt: '2025-12-06T05:46:40.000Z',
      tags: ['Build 42', 'Vehicles'],
      appMatches: true,
      previewUrl: expect.stringContaining('images.steamusercontent.com') as string,
    });
    expect(item.description).toContain('Mod ID: ExampleVehicles');
    expect(item.requiredItems).toEqual([
      { workshopId: '1000000002', title: 'Example Library' },
      { workshopId: '1000000009', title: null },
    ]);
  });

  it('asks the item and then all the titles at once, with the key and the game', async () => {
    await workshop().details('1000000001');

    expect(calls).toHaveLength(2);
    const [first, second] = calls;
    expect(first?.searchParams.get('publishedfileids[0]')).toBe('1000000001');
    expect(first?.searchParams.get('includechildren')).toBe('true');
    expect(first?.searchParams.get('includetags')).toBe('true');
    expect(first?.searchParams.get('key')).toBe(FAKE_STEAM_KEY);
    expect(second?.searchParams.get('publishedfileids[0]')).toBe('1000000002');
    expect(second?.searchParams.get('publishedfileids[1]')).toBe('1000000009');
  });

  it('does not make the second call for an item that requires nothing', async () => {
    const item = await workshop().details('1000000002');

    expect(item.requiredItems).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it.each([
    ['1000000004', 'collection'],
    ['1000000005', 'other_app'],
    ['1000000099', 'unavailable'],
  ])('refuses %s as not found, saying why (%s)', async (id, reason) => {
    const error = await failureOf(workshop().details(id));

    expect(error.code).toBe('WORKSHOP_ITEM_NOT_FOUND');
    expect(error.details).toEqual({ reason });
  });

  it('refuses a banned or private item as unavailable', async () => {
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/GetDetails/v1/`, () =>
        HttpResponse.json({
          response: {
            publishedfiledetails: [
              { publishedfileid: '1000000007', result: 1, consumer_appid: 108600, visibility: 2 },
            ],
          },
        }),
      ),
    );

    const error = await failureOf(workshop().details('1000000007'));

    expect(error.details).toEqual({ reason: 'unavailable' });
  });
});

describe('search', () => {
  it('sends the text, the order, the page and the size, and answers in our shape', async () => {
    const result = await workshop().search({ q: 'vehicle', sort: 'popular', page: 2, perPage: 5 });

    expect(calls).toHaveLength(1);
    const params = calls[0]?.searchParams;
    expect(params?.get('appid')).toBe('108600');
    expect(params?.get('search_text')).toBe('vehicle');
    expect(params?.get('query_type')).toBe('3');
    expect(params?.get('page')).toBe('2');
    expect(params?.get('numperpage')).toBe('5');
    expect(params?.get('filetype')).toBe('0');
    expect(result).toMatchObject({ total: 3, page: 2, perPage: 5 });
    expect(result.items.map((item) => item.workshopId)).toEqual([
      '1000000001',
      '1000000002',
      '1000000003',
    ]);
    expect(result.items[0]).toEqual({
      workshopId: '1000000001',
      title: 'Example Vehicle Pack',
      previewUrl: expect.any(String) as string,
      shortDescription: 'Two synthetic vehicles.',
      subscriptions: 1234,
      updatedAt: '2025-12-06T05:46:40.000Z',
      tags: ['Build 42', 'Vehicles'],
    });
  });

  it.each([
    ['relevance', '12'],
    ['popular', '3'],
    ['subscriptions', '9'],
    ['recent', '1'],
    ['updated', '21'],
  ] as const)('translates the order %s to the query type %s', async (sort, queryType) => {
    await workshop().search({ ...QUERY, sort });

    expect(calls[0]?.searchParams.get('query_type')).toBe(queryType);
  });

  it('leaves the text out of the call when it is empty', async () => {
    await workshop().search(QUERY);

    expect(calls[0]?.searchParams.has('search_text')).toBe(false);
  });

  it('answers an empty list with the total when there is nothing', async () => {
    const result = await workshop().search({ ...QUERY, q: 'empty', page: 9 });

    expect(result).toEqual({ items: [], total: 0, page: 9, perPage: 20 });
  });

  it('turns a preview that is not https from an allowed host into null', async () => {
    const item = (id: string, url: string) => ({
      publishedfileid: id,
      title: id,
      preview_url: url,
    });
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/QueryFiles/v1/`, () =>
        HttpResponse.json({
          response: {
            total: 3,
            publishedfiledetails: [
              item('1', 'http://images.steamusercontent.com/a'),
              item('2', 'https://evil.example.test/a'),
              item('3', 'https://images.steamusercontent.com/a'),
            ],
          },
        }),
      ),
    );

    const result = await workshop().search(QUERY);

    expect(result.items.map((entry) => entry.previewUrl)).toEqual([
      null,
      null,
      'https://images.steamusercontent.com/a',
    ]);
  });
});

describe('when the Steam does not answer properly', () => {
  const answers: [string, () => Response | Promise<Response>][] = [
    ['an error 500', () => new HttpResponse(null, { status: 500 })],
    ['a refused key', () => new HttpResponse('Forbidden', { status: 403 })],
    ['a body that is not JSON', () => new HttpResponse('<html>oops</html>')],
    ['JSON out of the scheme', () => HttpResponse.json({ response: 5 })],
  ];

  it.each(answers)('says STEAM_UNAVAILABLE for %s, without the key', async (_name, answer) => {
    server.use(http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, answer));

    for (const work of [workshop().search(QUERY), workshop().details('1000000001')]) {
      const error = await failureOf(work);
      expect(error.code).toBe('STEAM_UNAVAILABLE');
      expect(JSON.stringify({ message: error.message, details: error.details })).not.toContain(
        FAKE_STEAM_KEY,
      );
    }
  });

  it('says STEAM_UNAVAILABLE when the call takes too long', async () => {
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, async () => {
        await delay('infinite');
        return new HttpResponse(null);
      }),
    );

    const error = await failureOf(
      createSteamWorkshop({ apiKey: FAKE_STEAM_KEY, timeoutMs: 30 }).search(QUERY),
    );

    expect(error.code).toBe('STEAM_UNAVAILABLE');
    expect(error.message).not.toContain(FAKE_STEAM_KEY);
  });

  it('says STEAM_UNAVAILABLE without leaving when there is no key', async () => {
    const error = await failureOf(createSteamWorkshop({ apiKey: null }).search(QUERY));

    expect(error.code).toBe('STEAM_UNAVAILABLE');
    expect(calls).toEqual([]);
  });

  it('says STEAM_UNAVAILABLE when the network fails', async () => {
    server.use(
      http.get(`${STEAM_API_URL}/IPublishedFileService/:method/v1/`, () => HttpResponse.error()),
    );

    const error = await failureOf(workshop().details('1000000001'));

    expect(error.code).toBe('STEAM_UNAVAILABLE');
  });
});
