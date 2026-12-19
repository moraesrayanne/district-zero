import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock, type FakeClock } from '../../platform/clock';
import { activity as activityTable, alertAcks } from '../../platform/db/schema';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { createAlertsFixture, failedStatus, GAME_UPDATE, okStatus } from './test-support';

let database: TestDatabase;
let clock: FakeClock;
let fixture: ReturnType<typeof createAlertsFixture>;
const ana = { kind: 'user', id: 1, name: 'Ana' } as const;

beforeEach(() => {
  database = createTestDatabase();
  clock = createFakeClock(new Date('2026-12-09T12:00:00Z'));
  fixture = createAlertsFixture(database.db, clock);
});
afterEach(async () => {
  fixture.alerts.stop();
  database.cleanup();
  await Promise.resolve();
});

const kinds = async () => (await fixture.alerts.list()).map(({ kind }) => kind);

describe('the list', () => {
  it('has no alert when everything is quiet', async () => {
    expect(await fixture.alerts.list()).toEqual([]);
  });

  it('brings the failure, the pending changes and the unapplied ones from their sources', async () => {
    fixture.state.backup = failedStatus();
    fixture.state.pending = [{ author: ana }];

    expect(await kinds()).toEqual(['backup.failed', 'changes.pending']);

    fixture.state.externalStart = true;

    expect(await kinds()).toEqual(['backup.failed', 'changes.unapplied']);
  });

  it('keeps the other alerts when one source fails, and logs the error', async () => {
    fixture.state.backupFails = true;
    fixture.state.pending = [{ author: ana }];

    expect(await kinds()).toEqual(['changes.pending']);
    expect(fixture.lines().some((line) => line.source === 'backup')).toBe(true);
  });
});

describe('marking as seen', () => {
  const key = failedStatus().occurrenceKey as string;

  beforeEach(() => {
    fixture.state.backup = failedStatus();
  });

  it('hides the failure, keeps who marked it and records it in the Atividade', async () => {
    await fixture.alerts.acknowledge(key, 1, '203.0.113.7');

    expect(await kinds()).toEqual([]);
    const acks = await database.db.select().from(alertAcks);
    expect(acks).toEqual([{ alertId: key, userId: 1, ackedAt: clock.now() }]);
    const records = await database.db.select().from(activityTable);
    expect(records).toMatchObject([
      {
        actorUserId: 1,
        action: 'alert.acknowledged',
        details: { alertId: key, kind: 'backup.failed' },
        ip: '203.0.113.7',
      },
    ]);
  });

  it('keeps the first person and records once when the other marks it again', async () => {
    await fixture.alerts.acknowledge(key, 1);
    clock.advance(60_000);
    await fixture.alerts.acknowledge(key, 2);
    await fixture.alerts.acknowledge(key, 1);

    const acks = await database.db.select().from(alertAcks);
    expect(acks).toHaveLength(1);
    expect(acks[0]).toMatchObject({ userId: 1 });
    expect(await database.db.select().from(activityTable)).toHaveLength(1);
  });

  it('shows a new failure again, because its key is another', async () => {
    await fixture.alerts.acknowledge(key, 1);
    fixture.state.backup = failedStatus(new Date('2026-12-10T06:00:00.000Z'));

    expect(await kinds()).toEqual(['backup.failed']);
  });

  it('refuses an alert that does not take it, and one that is not on', async () => {
    fixture.state.pending = [{ author: ana }];

    await expect(fixture.alerts.acknowledge('changes.pending', 1)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(
      fixture.alerts.acknowledge('run:2020-01-01T00:00:00.000Z', 1),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await database.db.select().from(alertAcks)).toEqual([]);
    expect(await database.db.select().from(activityTable)).toEqual([]);
  });

  it('lets two people marking at the same time leave one record', async () => {
    await Promise.all([fixture.alerts.acknowledge(key, 1), fixture.alerts.acknowledge(key, 2)]);

    expect(await database.db.select().from(alertAcks)).toHaveLength(1);
    expect(await database.db.select().from(activityTable)).toHaveLength(1);
  });
});

describe('the event alerts', () => {
  it('publishes the whole list when the backup changes, and only then', async () => {
    await fixture.alerts.start();
    fixture.published.length = 0;

    fixture.state.backup = failedStatus();
    fixture.backupChanged();
    await fixture.alerts.refresh();

    expect(fixture.published).toHaveLength(1);
    expect(fixture.published[0]).toMatchObject({
      type: 'alerts',
      data: { alerts: [{ kind: 'backup.failed' }] },
    });

    await fixture.alerts.refresh();
    fixture.backupChanged();
    await fixture.alerts.refresh();

    expect(fixture.published).toHaveLength(1);
  });

  it('follows the events of the changes and of the server state', async () => {
    await fixture.alerts.start();
    fixture.published.length = 0;

    fixture.state.pending = [{ author: ana }];
    fixture.events.publish({ type: 'changes', data: { pendingCount: 1 } });
    await fixture.alerts.refresh();
    expect(fixture.published).toHaveLength(1);

    fixture.state.externalStart = true;
    fixture.events.publish({
      type: 'server.state',
      data: {} as never,
    });
    await fixture.alerts.refresh();

    expect(fixture.published).toHaveLength(2);
    expect(fixture.published[1]).toMatchObject({
      data: { alerts: [{ kind: 'changes.unapplied' }] },
    });
  });

  it('publishes the first list once, even an empty one', async () => {
    await fixture.alerts.start();

    expect(fixture.published).toMatchObject([{ type: 'alerts', data: { alerts: [] } }]);
  });

  it('publishes after a mark, and goes quiet when the backup is fine again', async () => {
    fixture.state.backup = failedStatus();
    await fixture.alerts.start();
    fixture.published.length = 0;

    await fixture.alerts.acknowledge(failedStatus().occurrenceKey as string, 1);
    expect(fixture.published).toMatchObject([{ data: { alerts: [] } }]);

    fixture.state.backup = okStatus();
    fixture.backupChanged();
    await fixture.alerts.refresh();

    expect(fixture.published).toHaveLength(1);
  });

  it('stops listening after stop()', async () => {
    await fixture.alerts.start();
    fixture.alerts.stop();
    fixture.published.length = 0;

    fixture.state.backup = failedStatus();
    fixture.backupChanged();
    fixture.events.publish({ type: 'changes', data: { pendingCount: 0 } });
    await Promise.resolve();

    expect(fixture.published).toEqual([]);
  });
});

describe('the new version of the game', () => {
  it('is in the list while the builds differ, and leaves when they match', async () => {
    fixture.state.gameUpdate = GAME_UPDATE;

    expect(await fixture.alerts.list()).toEqual([
      { kind: 'game.update_available', id: 'game.update_available', data: GAME_UPDATE },
    ]);

    fixture.state.gameUpdate = { ...GAME_UPDATE, installedBuildId: GAME_UPDATE.latestBuildId };

    expect(await kinds()).toEqual([]);
  });

  it('publishes when the watcher says its answer changed, and only then', async () => {
    await fixture.alerts.start();
    fixture.published.length = 0;

    fixture.state.gameUpdate = GAME_UPDATE;
    fixture.gameUpdateChanged();
    await fixture.alerts.refresh();

    expect(fixture.published).toHaveLength(1);
    expect(fixture.published[0]).toMatchObject({
      data: { alerts: [{ kind: 'game.update_available' }] },
    });

    fixture.gameUpdateChanged();
    await fixture.alerts.refresh();

    expect(fixture.published).toHaveLength(1);
  });

  it('does not take the other alerts down when its source fails', async () => {
    fixture.state.pending = [{ author: ana }];
    fixture.state.gameUpdateFails = true;

    expect(await kinds()).toEqual(['changes.pending']);
    expect(fixture.lines().some((line) => line.source === 'game update')).toBe(true);
  });

  it('cannot be marked as seen', async () => {
    fixture.state.gameUpdate = GAME_UPDATE;

    await expect(fixture.alerts.acknowledge('game.update_available', 1)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await database.db.select().from(activityTable)).toEqual([]);
  });
});
