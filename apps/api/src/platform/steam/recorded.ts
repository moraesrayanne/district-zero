import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type GameBuildSource } from '../../modules/alerts/ports';
import { type SteamWorkshop } from '../../modules/mods/ports';
import { createGameBuildSource } from './latest-build';
import { createSteamWorkshop } from './workshop';

// Where the recorded answers live: apps/api/test/fixtures/steam, each file the (reduced) JSON of one
// call. The same adapter reads them, so the recorded mode exercises the whole reading of the Steam.
export const RECORDED_DIR = fileURLToPath(new URL('../../../test/fixtures/steam', import.meta.url));

async function readJson(dir: string, name: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path.join(dir, name), 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
}

// A `fetch` that never leaves the process: a search answers with the recorded list (the text
// "empty" gives the empty one) and the details answer with the file of each requested id, or with
// the "not found" result of the Steam when there is none.
export function createRecordedFetch(dir: string = RECORDED_DIR): typeof fetch {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.includes('/QueryFiles/')) {
      const empty = url.searchParams.get('search_text')?.toLowerCase() === 'empty';
      const body = await readJson(dir, empty ? 'search-empty.json' : 'search.json');
      return body === undefined ? new Response(null, { status: 500 }) : json(body);
    }

    const ids = [...url.searchParams]
      .filter(([name]) => name.startsWith('publishedfileids['))
      .map(([, value]) => value);
    const details = await Promise.all(
      ids.map(async (id) => {
        const body = (await readJson(dir, `details-${id}.json`)) as
          { response?: { publishedfiledetails?: unknown[] } } | undefined;
        return body?.response?.publishedfiledetails?.[0] ?? { publishedfileid: id, result: 9 };
      }),
    );
    return json({ response: { publishedfiledetails: details } });
  };
}

export function createRecordedWorkshop(dir?: string): SteamWorkshop {
  // The key is never read: the recorded answers need none.
  return createSteamWorkshop({ apiKey: 'recorded', fetch: createRecordedFetch(dir) });
}

// Where the recorded answer of the source of the game build lives.
export const RECORDED_BUILD_DIR = fileURLToPath(
  new URL('../../../test/fixtures/steamcmd', import.meta.url),
);

// A `fetch` that never leaves the process: it answers with the recorded file of the app.
export function createRecordedBuildFetch(dir: string = RECORDED_BUILD_DIR): typeof fetch {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const body = await readJson(dir, `info-${url.pathname.split('/').pop()}.json`);
    return body === undefined ? new Response(null, { status: 404 }) : json(body);
  };
}

export function createRecordedGameBuildSource(dir?: string): GameBuildSource {
  return createGameBuildSource({ fetch: createRecordedBuildFetch(dir) });
}
