import { describe, expect, it } from 'vitest';

import { DEFAULT_QUERY, parseModsSearch, queryFromSearch } from './search';

describe('parseModsSearch', () => {
  it('keeps what is valid', () => {
    expect(
      parseModsSearch({ tab: 'workshop', q: ' damn ', sort: 'recent', page: '3', perPage: 24 }),
    ).toEqual({ tab: 'workshop', q: 'damn', sort: 'recent', page: 3, perPage: 24 });
  });

  it.each([
    { tab: 'other', sort: 'best', page: '0', perPage: '13' },
    { tab: 5, q: 7, sort: null, page: 'x', perPage: -1 },
    { page: '1.5', perPage: '100' },
    {},
  ])('drops what is invalid, without an error: %j', (raw) => {
    expect(parseModsSearch(raw)).toEqual({
      tab: undefined,
      q: undefined,
      sort: undefined,
      page: undefined,
      perPage: undefined,
    });
  });

  it('leaves out the defaults, so the address stays clean', () => {
    expect(parseModsSearch({ q: '', page: 1 })).toEqual(
      expect.objectContaining({ q: undefined, page: undefined }),
    );
  });

  it('cuts a text longer than the API accepts', () => {
    expect(parseModsSearch({ q: 'a'.repeat(300) }).q).toHaveLength(100);
  });
});

describe('queryFromSearch', () => {
  it('fills the defaults', () => {
    expect(queryFromSearch({})).toEqual(DEFAULT_QUERY);
    expect(queryFromSearch({ q: 'x', page: 2 })).toEqual({ ...DEFAULT_QUERY, q: 'x', page: 2 });
  });
});
