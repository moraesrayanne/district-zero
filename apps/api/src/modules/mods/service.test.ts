import { describe, expect, it } from 'vitest';
import { useSteamServer, FAKE_STEAM_KEY } from '../../../test/msw/steam';
import { createFakeClock } from '../../platform/clock';
import { createSteamWorkshop } from '../../platform/steam/workshop';
import { noInstalledSources } from './test-support';
import { DETAILS_TTL_MS, SEARCH_TTL_MS, createModsService } from './service';

const { calls } = useSteamServer();

function setup() {
  const clock = createFakeClock();
  const mods = createModsService({
    ...noInstalledSources,
    steam: createSteamWorkshop({ apiKey: FAKE_STEAM_KEY }),
    clock,
  });
  return { clock, mods };
}
const QUERY = { q: '', sort: 'relevance', page: 1, perPage: 20 } as const;

describe('details', () => {
  it('adds the Mod IDs of the description, and the damnlib-like required item with its title', async () => {
    const { mods } = setup();

    const item = await mods.details('1000000001');

    expect(item.modIds).toEqual(['ExampleVehicles', 'ExampleVehiclesTrailers']);
    expect(item.mapFolders).toEqual([]);
    expect(item.requiredItems[0]).toEqual({ workshopId: '1000000002', title: 'Example Library' });
    expect(item.description).toContain('[h1]Example Vehicle Pack[/h1]');
  });

  it('reads the map folders and the variations of the label', async () => {
    const { mods } = setup();

    const item = await mods.details('1000000003');

    expect(item.modIds).toEqual(['ExampleMap', 'ExampleMapExtras']);
    expect(item.mapFolders).toEqual(['example_map', 'Example Town, KY']);
  });

  it('gives no Mod ID when the page does not say one', async () => {
    const { mods } = setup();

    expect((await mods.details('1000000006')).modIds).toEqual([]);
  });

  it('does not call the Steam again inside the term, and does after it', async () => {
    const { mods, clock } = setup();

    await mods.details('1000000002');
    await mods.details('1000000002');
    expect(calls).toHaveLength(1);

    clock.advance(DETAILS_TTL_MS + 1);
    await mods.details('1000000002');
    expect(calls).toHaveLength(2);
  });

  it('does not keep an error: the next request tries again', async () => {
    const { mods } = setup();

    await expect(mods.details('1000000099')).rejects.toMatchObject({
      code: 'WORKSHOP_ITEM_NOT_FOUND',
    });
    await expect(mods.details('1000000099')).rejects.toMatchObject({
      code: 'WORKSHOP_ITEM_NOT_FOUND',
    });

    expect(calls).toHaveLength(2);
  });
});

describe('search', () => {
  it('keeps the answer for 60 seconds, by the whole query', async () => {
    const { mods, clock } = setup();

    await mods.search(QUERY);
    await mods.search(QUERY);
    await mods.search({ ...QUERY, page: 2 });
    expect(calls).toHaveLength(2);

    clock.advance(SEARCH_TTL_MS + 1);
    await mods.search(QUERY);
    expect(calls).toHaveLength(3);
  });

  it('keeps a limited number of answers', async () => {
    const mods = createModsService({
      ...noInstalledSources,
      steam: createSteamWorkshop({ apiKey: FAKE_STEAM_KEY }),
      clock: createFakeClock(),
      maxEntries: 2,
    });

    for (const page of [1, 2, 3]) await mods.search({ ...QUERY, page });
    calls.length = 0;
    await mods.search({ ...QUERY, page: 3 });
    await mods.search({ ...QUERY, page: 1 });

    // The last one is still kept; the first was the oldest and went out.
    expect(calls).toHaveLength(1);
  });
});
