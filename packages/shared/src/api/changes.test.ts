import { describe, expect, it } from 'vitest';
import {
  DiscardAllResponse,
  PendingChange,
  PendingChangesResponse,
  SubmitResult,
  UndoBody,
  UndoPreviewResponse,
  UndoResponse,
} from './changes';

const intent = {
  type: 'mod.install',
  workshopId: '1111111111',
  title: 'Example mod',
  modIds: ['exampleModA'],
  maps: [],
  requires: [],
};
const change = {
  id: 3,
  intent,
  author: { kind: 'user', id: 2, name: 'ana' },
  createdAt: '2026-12-09T12:00:00.000Z',
};

describe('PendingChange', () => {
  it('has the author and the date, and no IP or session', () => {
    expect(PendingChange.parse(change)).toEqual(change);
    expect(PendingChange.safeParse({ ...change, ip: '203.0.113.7' }).success).toBe(false);
    expect(PendingChange.safeParse({ ...change, author: { kind: 'unknown', id: 1 } }).success).toBe(
      false,
    );
  });

  it('answers a list with the pending ones', () => {
    expect(PendingChangesResponse.parse({ pending: [change] }).pending).toHaveLength(1);
    expect(DiscardAllResponse.parse({ discarded: 0 })).toEqual({ discarded: 0 });
    expect(DiscardAllResponse.safeParse({ discarded: -1 }).success).toBe(false);
  });
});

describe('undo', () => {
  it('asks for the password again, like the other sensitive actions', () => {
    expect(UndoBody.parse({ password: 'a-password' })).toEqual({ password: 'a-password' });
    expect(UndoBody.safeParse({}).success).toBe(false);
    expect(UndoResponse.parse({ operationId: 5 })).toEqual({ operationId: 5 });
  });

  it('tells what would be taken back and how many pending changes there are', () => {
    const preview = {
      available: true,
      keys: [{ file: 'serverIni', key: 'Mods' }],
      changes: [{ id: 1, intent, author: { kind: 'system' }, appliedAt: change.createdAt }],
      pendingCount: 2,
    };

    expect(UndoPreviewResponse.parse(preview)).toEqual(preview);
    expect(
      UndoPreviewResponse.safeParse({
        ...preview,
        keys: [...preview.keys, { file: 'sandboxVars', key: 'ZombieConfig.PopulationMultiplier' }],
      }).success,
    ).toBe(true);
    expect(
      UndoPreviewResponse.safeParse({ ...preview, keys: [{ file: 'other', key: 'Mods' }] }).success,
    ).toBe(false);
    expect(
      UndoPreviewResponse.parse({ available: false, keys: [], changes: [], pendingCount: 0 }),
    ).toBeDefined();
  });
});

describe('SubmitResult', () => {
  it('says whether it was written now or is waiting, with the warnings', () => {
    const result = { result: 'pending', changeId: 4, warnings: [{ code: 'BASE_MAP_MISSING' }] };

    expect(SubmitResult.parse(result)).toEqual(result);
    expect(SubmitResult.safeParse({ ...result, result: 'done' }).success).toBe(false);
    expect(SubmitResult.safeParse({ ...result, result: 'discarded' }).success).toBe(true);
  });
});
