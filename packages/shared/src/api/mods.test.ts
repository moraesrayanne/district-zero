import { describe, expect, it } from 'vitest';
import { InstallCheckResponse, InstallModRequest, InstallModResponse } from './mods';

const valid = { workshopId: '1000000002', modIds: ['damnlib'], mapFolders: [] };

describe('InstallModRequest', () => {
  it('accepts a Mod ID like damnlib and keeps the confirmation off by default', () => {
    expect(InstallModRequest.parse(valid)).toEqual({
      ...valid,
      acknowledgeMissingDependencies: false,
    });
  });

  it('accepts a map folder with a comma, which the vanilla maps have', () => {
    expect(InstallModRequest.safeParse({ ...valid, mapFolders: ['Muldraugh, KY'] }).success).toBe(
      true,
    );
  });

  it.each(['a;b', 'a=b', 'a\nb', 'a\rb', 'a\u0000b', '', ' a', 'a ', 'a,b', 'x'.repeat(101)])(
    'refuses the Mod ID %j',
    (modId) => {
      expect(InstallModRequest.safeParse({ ...valid, modIds: [modId] }).success).toBe(false);
    },
  );

  it.each(['a;b', 'a=b', 'a\nb', '', ' a', 'x'.repeat(101)])(
    'refuses the map folder %j',
    (folder) => {
      expect(InstallModRequest.safeParse({ ...valid, mapFolders: [folder] }).success).toBe(false);
    },
  );

  it('refuses repetitions, no Mod ID, too many of each and a Workshop ID that is not digits', () => {
    const many = (count: number) => Array.from({ length: count }, (_, index) => `mod${index}`);

    expect(InstallModRequest.safeParse({ ...valid, modIds: ['a', 'a'] }).success).toBe(false);
    expect(InstallModRequest.safeParse({ ...valid, mapFolders: ['m', 'm'] }).success).toBe(false);
    expect(InstallModRequest.safeParse({ ...valid, modIds: [] }).success).toBe(false);
    expect(InstallModRequest.safeParse({ ...valid, modIds: many(21) }).success).toBe(false);
    expect(InstallModRequest.safeParse({ ...valid, modIds: many(20) }).success).toBe(true);
    expect(InstallModRequest.safeParse({ ...valid, mapFolders: many(11) }).success).toBe(false);
    expect(InstallModRequest.safeParse({ ...valid, workshopId: '12ab' }).success).toBe(false);
  });

  it('refuses a field it does not know', () => {
    expect(InstallModRequest.safeParse({ ...valid, path: '/etc' }).success).toBe(false);
  });
});

describe('the answers of the install', () => {
  it('InstallModResponse is the result of the change plus the missing items', () => {
    const answer = {
      result: 'pending',
      changeId: 3,
      warnings: [],
      missingDependencies: [{ workshopId: '1000000009', title: null }],
    };

    expect(InstallModResponse.parse(answer)).toEqual(answer);
  });

  it('InstallCheckResponse carries the outcome and the other people with changes waiting', () => {
    const answer = {
      alreadyInstalled: false,
      missingDependencies: [],
      outcome: 'apply_now',
      otherUsersPending: [{ kind: 'user', id: 2, name: 'Bia' }],
    };

    expect(InstallCheckResponse.parse(answer)).toEqual(answer);
    expect(InstallCheckResponse.safeParse({ ...answer, outcome: 'now' }).success).toBe(false);
  });
});
