import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { createWorkshop } from './index';
import { createRecordedWorkshop } from './recorded';

describe('the recorded Workshop', () => {
  it('answers a search and the details from the files, with no key and no network', async () => {
    const workshop = createRecordedWorkshop();

    const list = await workshop.search({ q: '', sort: 'popular', page: 1, perPage: 20 });
    const item = await workshop.details('1000000001');

    expect(list.total).toBe(3);
    expect(item.requiredItems).toEqual([
      { workshopId: '1000000002', title: 'Example Library' },
      { workshopId: '1000000009', title: null },
    ]);
  });

  it('answers the empty list for the text "empty" and not found for an unknown id', async () => {
    const workshop = createRecordedWorkshop();

    expect(await workshop.search({ q: 'empty', sort: 'relevance', page: 1, perPage: 20 })).toEqual({
      items: [],
      total: 0,
      page: 1,
      perPage: 20,
    });
    await expect(workshop.details('1000000099')).rejects.toMatchObject({
      code: 'WORKSHOP_ITEM_NOT_FOUND',
    });
  });

  it('is what the configuration picks for DZ_STEAM_MODE=recorded', async () => {
    const result = loadConfig({ NODE_ENV: 'test', DZ_STEAM_MODE: 'recorded' });
    if (!result.ok) throw new Error(result.problems.join('; '));

    const list = await createWorkshop(result.config).search({
      q: '',
      sort: 'relevance',
      page: 1,
      perPage: 5,
    });

    expect(list.items).toHaveLength(3);
  });

  it('without a key the real mode answers STEAM_UNAVAILABLE without leaving', async () => {
    const result = loadConfig({ NODE_ENV: 'test' });
    if (!result.ok) throw new Error(result.problems.join('; '));

    await expect(
      createWorkshop(result.config).search({ q: '', sort: 'relevance', page: 1, perPage: 5 }),
    ).rejects.toMatchObject({ code: 'STEAM_UNAVAILABLE' });
  });
});
