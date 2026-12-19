// Records real answers of the Steam Web API, reduced to the fields the adapter reads, into
// apps/api/test/fixtures/steam. Run by hand, with your own key in the environment:
//
//   DZ_STEAM_API_KEY=... yarn workspace @dz/api record:steam <workshopId> [<workshopId> ...]
//
// Review every file before committing: the reduction drops what the adapter does not read (the
// author and any other person data), but the text of the page and its title are the author's.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RawItem } from '../src/platform/steam/raw';
import { PROJECT_ZOMBOID_APP_ID, STEAM_API_URL } from '../src/platform/steam/workshop';

const key = process.env.DZ_STEAM_API_KEY;
const ids = process.argv.slice(2).filter((id) => /^\d{1,20}$/.test(id));
if (!key || ids.length === 0) {
  console.error('Usage: DZ_STEAM_API_KEY=... record:steam <workshopId> [<workshopId> ...]');
  process.exit(1);
}

const dir = fileURLToPath(new URL('../test/fixtures/steam', import.meta.url));

async function call(method: string, params: URLSearchParams): Promise<{ response: unknown }> {
  params.set('key', key ?? '');
  const response = await fetch(
    `${STEAM_API_URL}/IPublishedFileService/${method}/v1/?${params.toString()}`,
  );
  // The address holds the key: it is never printed.
  if (!response.ok) throw new Error(`${method} answered ${response.status}`);
  return (await response.json()) as { response: unknown };
}

// The schema strips every field it does not know.
function reduced(items: unknown): unknown[] {
  return (Array.isArray(items) ? items : []).map((item) => RawItem.parse(item));
}

async function save(name: string, body: unknown) {
  await writeFile(path.join(dir, name), `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  console.log(`wrote ${name}`);
}

await mkdir(dir, { recursive: true });

for (const id of ids) {
  const params = new URLSearchParams({
    'publishedfileids[0]': id,
    includechildren: 'true',
    includetags: 'true',
    short_description: 'false',
  });
  const { response } = await call('GetDetails', params);
  const items = (response as { publishedfiledetails?: unknown }).publishedfiledetails;
  await save(`details-${id}.json`, { response: { publishedfiledetails: reduced(items) } });
}

const search = new URLSearchParams({
  appid: String(PROJECT_ZOMBOID_APP_ID),
  query_type: '9',
  page: '1',
  numperpage: '5',
  filetype: '0',
  return_tags: 'true',
  return_previews: 'true',
  return_short_description: 'true',
});
const { response } = await call('QueryFiles', search);
const found = response as { total?: number; publishedfiledetails?: unknown };
await save('search.json', {
  response: { total: found.total ?? 0, publishedfiledetails: reduced(found.publishedfiledetails) },
});
