import { describe, expect, it } from 'vitest';
import { WORLD_CHANGES_MAX, WorldChangesBody, WorldChangesResponse, WorldResponse } from './world';

const change = (key: string, value: number | boolean | string = 1) => ({ key, value });

describe('WorldResponse', () => {
  it('has the categories, and nothing else', () => {
    expect(WorldResponse.parse({ categories: [] })).toEqual({ categories: [] });
    expect(WorldResponse.safeParse({ categories: [], administrators: [] }).success).toBe(false);
    expect(WorldResponse.safeParse({}).success).toBe(false);
  });
});

describe('WorldChangesBody', () => {
  it('takes the three kinds of value and the keys to replace', () => {
    const body = {
      changes: [change('Zombies', 2), change('Alarm', true), change('ServerWelcome', 'a;b')],
      replace: ['Zombies'],
    };

    expect(WorldChangesBody.parse(body)).toEqual(body);
    expect(WorldChangesBody.parse({ changes: [change('A')] })).toEqual({ changes: [change('A')] });
  });

  it('refuses an empty list', () => {
    expect(WorldChangesBody.safeParse({ changes: [] }).success).toBe(false);
    expect(WorldChangesBody.safeParse({}).success).toBe(false);
  });

  it('refuses a key twice', () => {
    const parsed = WorldChangesBody.safeParse({ changes: [change('A', 1), change('A', 2)] });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path).toEqual(['changes', 1, 'key']);
  });

  it('takes 400 changes and refuses 401', () => {
    const list = (size: number) =>
      Array.from({ length: size }, (_, index) => change(`Option${index}`));

    expect(WORLD_CHANGES_MAX).toBe(400);
    expect(WorldChangesBody.safeParse({ changes: list(400) }).success).toBe(true);
    expect(WorldChangesBody.safeParse({ changes: list(401) }).success).toBe(false);
  });

  it('refuses a key that is not a path of the file, a text that breaks the file and extras', () => {
    expect(WorldChangesBody.safeParse({ changes: [change('A.B.C.D')] }).success).toBe(false);
    expect(WorldChangesBody.safeParse({ changes: [change('A', 'a"b')] }).success).toBe(false);
    expect(WorldChangesBody.safeParse({ changes: [change('A')], dryRun: true }).success).toBe(
      false,
    );
    expect(WorldChangesBody.safeParse({ changes: [{ ...change('A'), previous: 1 }] }).success).toBe(
      false,
    );
    expect(WorldChangesBody.safeParse({ changes: [change('A')], replace: ['A B'] }).success).toBe(
      false,
    );
  });
});

describe('WorldChangesResponse', () => {
  it('says what happened, which changes were made and what the catalog set on its own', () => {
    const response = {
      result: 'pending',
      changeIds: [4, 5],
      derived: ['ZombieConfig.PopulationMultiplier'],
      warnings: [{ code: 'BASE_MAP_MISSING' }],
    };

    expect(WorldChangesResponse.parse(response)).toEqual(response);
    expect(
      WorldChangesResponse.parse({
        ...response,
        result: 'applied',
        copyCreatedAt: '2026-12-16T12:00:00.000Z',
      }),
    ).toBeDefined();
  });

  it('has no "discarded": nothing in the Mundo takes a change back', () => {
    expect(
      WorldChangesResponse.safeParse({
        result: 'discarded',
        changeIds: [1],
        derived: [],
        warnings: [],
      }).success,
    ).toBe(false);
  });
});
