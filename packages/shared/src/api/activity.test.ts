import { describe, expect, it } from 'vitest';
import { ActivityItem, ActivityPage, ActivityQuery } from './activity';

const item = {
  id: 7,
  at: '2026-03-04T09:00:35.000Z',
  author: { kind: 'user', id: 2, name: 'ana' },
  action: 'server.start',
  details: {},
};

describe('ActivityItem', () => {
  it('accepts a user, the system and a user that no longer exists', () => {
    expect(ActivityItem.parse(item)).toEqual(item);
    expect(ActivityItem.parse({ ...item, author: { kind: 'system' } }).author).toEqual({
      kind: 'system',
    });
    expect(ActivityItem.parse({ ...item, author: { kind: 'unknown', id: 9 } }).author).toEqual({
      kind: 'unknown',
      id: 9,
    });
  });

  it('refuses an item with an IP', () => {
    expect(ActivityItem.safeParse({ ...item, ip: '203.0.113.7' }).success).toBe(false);
  });

  it('refuses an action that is not a known type', () => {
    expect(ActivityItem.safeParse({ ...item, action: 'server.explode' }).success).toBe(false);
  });
});

describe('ActivityPage', () => {
  it('accepts the last page and an empty one', () => {
    expect(ActivityPage.parse({ items: [item], nextCursor: null }).nextCursor).toBeNull();
    expect(ActivityPage.parse({ items: [], nextCursor: null }).items).toEqual([]);
  });
});

describe('ActivityQuery', () => {
  it('reads 50 items when the limit is not given', () => {
    expect(ActivityQuery.parse({}).limit).toBe(50);
  });

  it('reads the limit from the query string text', () => {
    expect(ActivityQuery.parse({ limit: '100' }).limit).toBe(100);
  });

  it('refuses a limit outside 1 to 100', () => {
    expect(ActivityQuery.safeParse({ limit: '0' }).success).toBe(false);
    expect(ActivityQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(ActivityQuery.safeParse({ limit: '1.5' }).success).toBe(false);
  });
});
