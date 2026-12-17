import type {
  AppliedKey,
  ChangeIntent,
  ModInstallIntent,
  ModRemoveIntent,
  SandboxSetIntent,
} from '@dz/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../core/errors/app-error';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createChangesRepository, type ChangesRepository } from './index';
import { changes, changeSets } from './schema';

const NOW = new Date('2026-12-09T12:00:00.000Z');
const ANA = 2;
const BIA = 3;

const install = (workshopId = '1111111111'): ModInstallIntent => ({
  type: 'mod.install',
  workshopId,
  title: 'Example mod',
  modIds: [`mod${workshopId}`],
  maps: [],
  requires: [],
});

const sandbox = (key: string, value: number): SandboxSetIntent => ({
  type: 'sandbox.set',
  key,
  value,
  expectedPrevious: 4,
  name: 'Opção de exemplo',
  valueText: String(value),
  previousText: '4',
});

const keys: AppliedKey[] = [
  { file: 'serverIni', key: 'Mods', previous: 'a', applied: 'a;b' },
  { file: 'serverIni', key: 'WorkshopItems', previous: '1', applied: '1;2' },
];

let database: TestDatabase;
let repository: ChangesRepository;
const clock = createFakeClock(NOW);
const logger = { error: vi.fn() };

beforeEach(() => {
  database = createTestDatabase();
  clock.set(NOW);
  logger.error.mockClear();
  repository = createChangesRepository(database.db, { clock, logger });
});

afterEach(() => {
  database.cleanup();
});

const setRows = () => database.db.select().from(changeSets);
const changeRow = (id: number) =>
  database.db
    .select()
    .from(changes)
    .where(eq(changes.id, id))
    .then((rows) => rows[0]);

async function apply(setId: number, operationId = 9) {
  await repository.markApplying(setId, keys, 9);
  return repository.markApplied(setId, operationId);
}

describe('addChange', () => {
  it('creates the open set when there is none, and puts the change in it', async () => {
    expect(await repository.getOpenSet()).toBeNull();

    const { changeId, setId } = await repository.addChange(install(), ANA);

    const open = await repository.getOpenSet();
    expect(open).toEqual({
      id: setId,
      status: 'pending',
      createdAt: NOW,
      appliedKeys: null,
      operationId: null,
    });
    expect(await changeRow(changeId)).toMatchObject({
      changeSetId: setId,
      intent: 'mod.install',
      target: 'mod:1111111111',
      authorUserId: ANA,
      status: 'pending',
      createdAt: NOW,
      resolvedAt: null,
      resolvedByUserId: null,
      replacedBy: null,
    });
    expect(await setRows()).toHaveLength(1);
  });

  it('uses the same set for the next changes, whoever makes them', async () => {
    const first = await repository.addChange(install('1'), ANA);
    const second = await repository.addChange(install('2'), BIA);

    expect(second.setId).toBe(first.setId);
    expect(second.changeId).not.toBe(first.changeId);
    expect(await setRows()).toHaveLength(1);
  });

  it('keeps the intent as the schema reads it back', async () => {
    const intent = { ...install(), maps: ['Muldraugh, KY'], requires: ['baseMod'] };
    await repository.addChange(intent, ANA);

    const [pending] = await repository.listPending();

    expect(pending?.intent).toEqual(intent);
  });

  it('refuses an intent that would break the file, and saves nothing', async () => {
    const bad: ChangeIntent = { ...install(), modIds: ['bad;Password=x'] };

    await expect(repository.addChange(bad, ANA)).rejects.toThrow();

    expect(await setRows()).toEqual([]);
    expect(await database.db.select().from(changes)).toEqual([]);
  });

  it('does not take changes while the set is being applied', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    const error = await repository.addChange(install('2'), BIA).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('CONFLICT');
    expect(await database.db.select().from(changes)).toHaveLength(1);
  });

  it('creates a new set once the last one is applied', async () => {
    const first = await repository.addChange(install(), ANA);
    await apply(first.setId);

    const second = await repository.addChange(install('2'), ANA);

    expect(second.setId).not.toBe(first.setId);
    expect(await setRows()).toHaveLength(2);
  });
});

describe('addChanges', () => {
  it('puts all of them in the same set, in one transaction', async () => {
    const result = await repository.addChanges(
      [{ intent: sandbox('A', 1) }, { intent: sandbox('B', 2) }, { intent: install() }],
      ANA,
    );

    expect(result.added.map((entry) => entry.changeId)).toEqual([1, 2, 3]);
    expect(result.added.every((entry) => entry.replaced.length === 0)).toBe(true);
    expect(await setRows()).toHaveLength(1);
    const pending = await repository.listPending();
    expect(pending.map((change) => change.target)).toEqual([
      'sandbox:A',
      'sandbox:B',
      'mod:1111111111',
    ]);
    expect(new Set(pending.map((change) => change.changeSetId))).toEqual(new Set([result.setId]));
  });

  it('takes the open set that is there, and replaces each entry its own changes', async () => {
    const first = await repository.addChanges(
      [{ intent: sandbox('A', 1) }, { intent: sandbox('B', 1) }],
      BIA,
    );

    const result = await repository.addChanges(
      [
        { intent: sandbox('A', 2), replaces: [1] },
        { intent: sandbox('B', 2), replaces: [2] },
      ],
      ANA,
    );

    expect(result.setId).toBe(first.setId);
    expect(result.added).toEqual([
      { changeId: 3, replaced: [1] },
      { changeId: 4, replaced: [2] },
    ]);
    expect(await changeRow(1)).toMatchObject({
      status: 'discarded',
      replacedBy: 3,
      resolvedByUserId: ANA,
    });
    expect(await changeRow(2)).toMatchObject({ status: 'discarded', replacedBy: 4 });
  });

  it('saves none when one of them is not valid', async () => {
    const bad = { ...sandbox('B', 2), name: '' };

    await expect(
      repository.addChanges([{ intent: sandbox('A', 1) }, { intent: bad }], ANA),
    ).rejects.toThrow();

    expect(await setRows()).toEqual([]);
    expect(await repository.listPending()).toEqual([]);
  });

  it('refuses a set that is being applied, and saves none', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    const error = await repository
      .addChanges([{ intent: sandbox('A', 1) }, { intent: sandbox('B', 2) }], BIA)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'CONFLICT' });
    expect(await database.db.select().from(changes)).toHaveLength(1);
  });
});

describe('only one open set', () => {
  const insertSet = (status: 'pending' | 'applying' | 'applied') =>
    database.db.insert(changeSets).values({ status, kind: 'normal', createdAt: NOW });

  it('refuses a second pending set', async () => {
    await insertSet('pending');

    await expect(insertSet('pending')).rejects.toThrow();
    expect(await setRows()).toHaveLength(1);
  });

  it('refuses a pending set next to an applying one', async () => {
    await insertSet('applying');

    await expect(insertSet('pending')).rejects.toThrow();
    await expect(insertSet('applying')).rejects.toThrow();
  });

  it('takes as many closed sets as there are', async () => {
    await insertSet('pending');
    await insertSet('applied');
    await insertSet('applied');

    expect(await setRows()).toHaveLength(3);
  });
});

describe('listInstalls', () => {
  const remove = (workshopId: string): ModRemoveIntent => ({
    type: 'mod.remove',
    workshopId,
    title: 'Example mod',
    modIds: [`mod${workshopId}`],
    maps: [],
  });

  it('gives the install changes of the items, pending or applied, oldest first', async () => {
    const applied = await repository.addChange(install('1'), ANA);
    await apply(applied.setId);
    const pending = await repository.addChange(install('1'), BIA);
    await repository.addChange(install('2'), BIA);
    await repository.addChange(install('3'), BIA);

    const found = await repository.listInstalls(['1', '2']);

    expect(found.map((change) => change.id)).toEqual([applied.changeId, pending.changeId, 3]);
  });

  it('leaves out what was discarded, taken back, a removal and other items', async () => {
    const a = await repository.addChange(install('1'), ANA);
    await repository.markDiscarded([a.changeId], ANA);
    await repository.addChange(remove('1'), ANA);
    await repository.addChange(install('9'), ANA);

    expect(await repository.listInstalls(['1'])).toEqual([]);
  });

  it('answers an empty list without asking the database when there are no items', async () => {
    await repository.addChange(install('1'), ANA);

    expect(await repository.listInstalls([])).toEqual([]);
  });
});

describe('listPending', () => {
  it('lists the pending changes of the open set, oldest first', async () => {
    const a = await repository.addChange(install('1'), ANA);
    const b = await repository.addChange(install('2'), BIA);

    expect((await repository.listPending()).map((change) => change.id)).toEqual([
      a.changeId,
      b.changeId,
    ]);
  });

  it('leaves out what was discarded or applied', async () => {
    const a = await repository.addChange(install('1'), ANA);
    await repository.addChange(install('2'), BIA);
    await repository.markDiscarded([a.changeId], ANA);

    expect((await repository.listPending()).map((change) => change.intent)).toMatchObject([
      { workshopId: '2' },
    ]);

    const open = await repository.getOpenSet();
    await apply(open?.id ?? 0);
    expect(await repository.listPending()).toEqual([]);
  });

  it('still lists them while the set is being applied', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    expect(await repository.listPending()).toHaveLength(1);
  });

  it('logs the id, never the content, and fails when a stored change does not match the schema', async () => {
    const { changeId } = await repository.addChange(install(), ANA);
    database.db
      .update(changes)
      .set({ data: { type: 'mod.install', workshopId: 'not-a-number' } as never })
      .where(eq(changes.id, changeId))
      .run();

    await expect(repository.listPending()).rejects.toThrow(/does not match/);

    expect(logger.error).toHaveBeenCalledWith(
      { changeId },
      'a stored change does not match its schema',
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('not-a-number');
  });
});

describe('addChange replacing others', () => {
  it('discards what it replaces in the same transaction, pointing to the new change', async () => {
    const old = await repository.addChange(install('1'), ANA);

    const added = await repository.addChange(install('2'), BIA, [old.changeId]);

    expect(added.replaced).toEqual([old.changeId]);
    expect(await changeRow(old.changeId)).toMatchObject({
      status: 'discarded',
      replacedBy: added.changeId,
      resolvedByUserId: BIA,
      resolvedAt: NOW,
    });
    expect((await repository.listPending()).map((change) => change.id)).toEqual([added.changeId]);
  });

  it('leaves alone what is not pending any more, and says so', async () => {
    const old = await repository.addChange(install('1'), ANA);
    await repository.markDiscarded([old.changeId], ANA);

    const added = await repository.addChange(install('2'), BIA, [old.changeId, 999]);

    expect(added.replaced).toEqual([]);
    expect(await changeRow(old.changeId)).toMatchObject({ replacedBy: null });
  });
});

describe('getChange', () => {
  it('gives a change of any state, and null for one that does not exist', async () => {
    const { changeId } = await repository.addChange(install(), ANA);
    await repository.markDiscarded([changeId], BIA);

    expect(await repository.getChange(changeId)).toMatchObject({
      id: changeId,
      status: 'discarded',
      resolvedByUserId: BIA,
    });
    expect(await repository.getChange(999)).toBeNull();
  });
});

describe('markApplying', () => {
  it('moves a pending set to applying, with the keys it will change', async () => {
    const { setId } = await repository.addChange(install(), ANA);

    expect(await repository.markApplying(setId, keys, 9)).toBe(true);

    expect(await repository.getOpenSet()).toMatchObject({
      id: setId,
      status: 'applying',
      appliedKeys: keys,
      operationId: 9,
    });
  });

  it('does not do it twice, nor for a set that is not pending', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    expect(await repository.markApplying(setId, [], 9)).toBe(false);
    expect((await repository.getOpenSet())?.appliedKeys).toEqual(keys);
    expect(await repository.markApplying(999, keys, 9)).toBe(false);
  });
});

describe('updateApplying', () => {
  it('replaces the keys of a set that is applying and the operation that did it', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, [keys[0]!], 9);

    expect(await repository.updateApplying(setId, keys, 10)).toBe(true);

    expect(await repository.getOpenSet()).toMatchObject({
      status: 'applying',
      appliedKeys: keys,
      operationId: 10,
    });
  });

  it('does nothing to a set that is pending, closed or missing', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    expect(await repository.updateApplying(setId, keys, 10)).toBe(false);
    expect((await repository.getOpenSet())?.appliedKeys).toBeNull();

    await apply(setId);
    expect(await repository.updateApplying(setId, [], 10)).toBe(false);
    expect(await repository.updateApplying(999, keys, 10)).toBe(false);
  });
});

describe('reopen', () => {
  it('takes an applying set back to pending, without the keys and the operation', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    expect(await repository.reopen(setId)).toBe(true);

    expect(await repository.getOpenSet()).toMatchObject({
      id: setId,
      status: 'pending',
      appliedKeys: null,
      operationId: null,
    });
    expect(await repository.markApplying(setId, keys, 10)).toBe(true);
  });

  it('keeps the keys it is told to keep, so the next attempt finds the value of before', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    expect(await repository.reopen(setId, [keys[0]!])).toBe(true);

    expect(await repository.getOpenSet()).toMatchObject({
      status: 'pending',
      appliedKeys: [keys[0]],
      operationId: null,
    });
  });

  it('does nothing to a set that is pending or closed', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    expect(await repository.reopen(setId)).toBe(false);

    await apply(setId);
    expect(await repository.reopen(setId)).toBe(false);
    expect((await setRows())[0]?.status).toBe('applied');
  });
});

describe('markApplied', () => {
  it('closes the set with the operation and the time, and applies its pending changes', async () => {
    const a = await repository.addChange(install('1'), ANA);
    const b = await repository.addChange(install('2'), BIA);
    await repository.markApplying(a.setId, keys, 9);
    clock.advance(60_000);

    expect(await repository.markApplied(a.setId, 7)).toBe(true);

    const [set] = await setRows();
    expect(set).toMatchObject({
      status: 'applied',
      operationId: 7,
      appliedAt: new Date(NOW.getTime() + 60_000),
      appliedKeys: keys,
    });
    for (const id of [a.changeId, b.changeId]) {
      expect(await changeRow(id)).toMatchObject({
        status: 'applied',
        resolvedAt: new Date(NOW.getTime() + 60_000),
        resolvedByUserId: null,
      });
    }
    expect(await repository.getOpenSet()).toBeNull();
  });

  it('only closes a set that is being applied', async () => {
    const { setId, changeId } = await repository.addChange(install(), ANA);

    expect(await repository.markApplied(setId, 7)).toBe(false);

    expect((await repository.getOpenSet())?.status).toBe('pending');
    expect((await changeRow(changeId))?.status).toBe('pending');
    await apply(setId);
    expect(await repository.markApplied(setId, 8)).toBe(false);
    expect((await setRows())[0]?.operationId).toBe(9);
  });

  it('leaves a discarded change as it was', async () => {
    const a = await repository.addChange(install('1'), ANA);
    const b = await repository.addChange(install('2'), ANA);
    await repository.markDiscarded([a.changeId], BIA);

    await apply(a.setId);

    expect((await changeRow(a.changeId))?.status).toBe('discarded');
    expect((await changeRow(b.changeId))?.status).toBe('applied');
  });
});

describe('markDiscarded', () => {
  it('discards a pending change, with who and when', async () => {
    const a = await repository.addChange(install('1'), ANA);
    await repository.addChange(install('2'), ANA);
    clock.advance(5000);

    expect(await repository.markDiscarded([a.changeId], BIA)).toBe(1);

    expect(await changeRow(a.changeId)).toMatchObject({
      status: 'discarded',
      resolvedAt: new Date(NOW.getTime() + 5000),
      resolvedByUserId: BIA,
    });
    expect((await repository.getOpenSet())?.status).toBe('pending');
  });

  it('discards nothing, and says 0, for one that was already applied', async () => {
    const { setId, changeId } = await repository.addChange(install(), ANA);
    await apply(setId);
    const before = await changeRow(changeId);

    expect(await repository.markDiscarded([changeId], BIA)).toBe(0);

    expect(await changeRow(changeId)).toEqual(before);
  });

  it('discards nothing while the set is being applied', async () => {
    const { setId, changeId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    expect(await repository.markDiscarded([changeId], BIA)).toBe(0);

    expect((await changeRow(changeId))?.status).toBe('pending');
  });

  it('does it once: the second call finds nothing pending', async () => {
    const { changeId } = await repository.addChange(install(), ANA);

    expect(await repository.markDiscarded([changeId], ANA)).toBe(1);
    expect(await repository.markDiscarded([changeId], BIA)).toBe(0);
    expect((await changeRow(changeId))?.resolvedByUserId).toBe(ANA);
  });

  it('counts only the ones it discarded among the ids it was given', async () => {
    const a = await repository.addChange(install('1'), ANA);
    const b = await repository.addChange(install('2'), ANA);
    await repository.markDiscarded([a.changeId], ANA);

    expect(await repository.markDiscarded([a.changeId, b.changeId, 999], BIA)).toBe(1);
  });

  it('does nothing for an empty list', async () => {
    await repository.addChange(install(), ANA);

    expect(await repository.markDiscarded([], ANA)).toBe(0);
    expect(await repository.listPending()).toHaveLength(1);
  });

  it('discards the set when none of its changes is left, so the next change starts a new one', async () => {
    const a = await repository.addChange(install('1'), ANA);
    const b = await repository.addChange(install('2'), ANA);

    expect(await repository.markDiscarded([a.changeId, b.changeId], ANA)).toBe(2);

    expect(await repository.getOpenSet()).toBeNull();
    expect((await setRows())[0]?.status).toBe('discarded');
    const next = await repository.addChange(install('3'), ANA);
    expect(next.setId).not.toBe(a.setId);
  });
});

describe('listAppliedSince', () => {
  it('lists what was applied from that moment on, oldest first', async () => {
    const first = await repository.addChange(install('1'), ANA);
    await apply(first.setId);
    clock.advance(3_600_000);
    const second = await repository.addChange(install('2'), BIA);
    const third = await repository.addChange(install('3'), BIA);
    await apply(second.setId);

    const since = await repository.listAppliedSince(new Date(NOW.getTime() + 1000));

    expect(since.map((change) => change.id)).toEqual([second.changeId, third.changeId]);
    expect(since[0]).toMatchObject({ authorUserId: BIA, status: 'applied' });
    expect((await repository.listAppliedSince(NOW)).map((change) => change.id)).toEqual([
      first.changeId,
      second.changeId,
      third.changeId,
    ]);
  });

  it('leaves out what is pending or discarded', async () => {
    const a = await repository.addChange(install('1'), ANA);
    const b = await repository.addChange(install('2'), ANA);
    await repository.markDiscarded([b.changeId], ANA);

    expect(await repository.listAppliedSince(NOW)).toEqual([]);

    await apply(a.setId);
    expect((await repository.listAppliedSince(NOW)).map((change) => change.id)).toEqual([
      a.changeId,
    ]);
  });
});

describe('listLastSandboxApplied', () => {
  it('gives the last applied change of each option, and leaves out the rest', async () => {
    const first = await repository.addChange(sandbox('Zombies', 2), ANA);
    const other = await repository.addChange(sandbox('Zone.Speed', 1), ANA);
    await repository.addChange(install('1'), ANA);
    await apply(first.setId);
    clock.advance(60_000);

    const second = await repository.addChange(sandbox('Zombies', 3), BIA);
    const pending = await repository.addChange(sandbox('Zombies', 5), BIA);
    const discarded = await repository.addChange(sandbox('Other', 1), BIA);
    await repository.markDiscarded([discarded.changeId, pending.changeId], BIA);
    await apply(second.setId);
    await repository.addChange(sandbox('Zombies', 6), ANA);

    const last = await repository.listLastSandboxApplied();

    expect(last.map((change) => change.id)).toEqual([other.changeId, second.changeId]);
    expect(last[1]).toMatchObject({ authorUserId: BIA, status: 'applied' });
  });

  it('is empty when nothing was applied', async () => {
    await repository.addChange(sandbox('Zombies', 2), ANA);
    expect(await repository.listLastSandboxApplied()).toEqual([]);
  });
});

describe('the tables', () => {
  it('keep nothing but the three lists of the file in applied_keys', async () => {
    const { setId } = await repository.addChange(install(), ANA);
    await repository.markApplying(setId, keys, 9);

    const [set] = await setRows();

    expect(Object.keys(set?.appliedKeys?.[0] ?? {}).sort()).toEqual([
      'applied',
      'file',
      'key',
      'previous',
    ]);
  });
});

describe('listAppliedSets', () => {
  it('gives the sets applied after the time, oldest first, with their applied changes', async () => {
    const first = await repository.addChange(install('1'), ANA);
    await apply(first.setId, 1);
    clock.set(new Date(NOW.getTime() + 60_000));
    const second = await repository.addChange(install('2'), BIA);
    await apply(second.setId, 2);
    await repository.addChange(install('3'), ANA);

    const all = await repository.listAppliedSets(null);
    const later = await repository.listAppliedSets(NOW);

    expect(all.map((set) => [set.id, set.kind, set.changes.map((change) => change.id)])).toEqual([
      [first.setId, 'normal', [first.changeId]],
      [second.setId, 'normal', [second.changeId]],
    ]);
    expect(all[0]?.appliedKeys).toEqual(keys);
    expect(later.map((set) => set.id)).toEqual([second.setId]);
    expect(await repository.listAppliedSets(new Date(NOW.getTime() + 60_000))).toEqual([]);
  });
});

describe('createUndoSet', () => {
  it('rolls the sets and their changes back, and creates the undo set already applied', async () => {
    const a = await repository.addChange(install('1'), ANA);
    await apply(a.setId, 1);
    const b = await repository.addChange(install('2'), BIA);
    await apply(b.setId, 2);

    const undoId = await repository.createUndoSet({
      undoOf: [a.setId, b.setId],
      appliedKeys: keys,
      operationId: 5,
    });

    const rows = await setRows();
    expect(rows.map((row) => [row.id, row.status, row.kind])).toEqual([
      [a.setId, 'rolled_back', 'normal'],
      [b.setId, 'rolled_back', 'normal'],
      [undoId, 'applied', 'undo'],
    ]);
    expect(rows[2]).toMatchObject({ undoOf: [a.setId, b.setId], operationId: 5, appliedAt: NOW });
    expect((await changeRow(a.changeId))?.status).toBe('rolled_back');
    expect((await repository.listAppliedSets(null)).map((set) => set.kind)).toEqual(['undo']);
    expect(await repository.getOpenSet()).toBeNull();
  });

  it('changes nothing when one of the sets is not applied any more', async () => {
    const a = await repository.addChange(install('1'), ANA);
    await apply(a.setId, 1);
    const open = await repository.addChange(install('2'), BIA);

    await expect(
      repository.createUndoSet({
        undoOf: [a.setId, open.setId],
        appliedKeys: keys,
        operationId: 5,
      }),
    ).rejects.toMatchObject({ code: 'NOTHING_TO_UNDO' });

    expect((await setRows()).map((row) => row.status)).toEqual(['applied', 'pending']);
    expect((await changeRow(a.changeId))?.status).toBe('applied');
  });
});
