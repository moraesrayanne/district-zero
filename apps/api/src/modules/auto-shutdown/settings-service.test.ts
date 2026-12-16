import { type AutoShutdownChangedDetails } from '@dz/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeClock, type FakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { activity as activityTable, settings } from '../../platform/db/schema';
import { AppError } from '../../core/errors/app-error';
import { DEFAULT_AUTO_SHUTDOWN_SETTINGS } from './settings-service';
import { createSettingsFixture } from './test-support';

let database: TestDatabase;
let clock: FakeClock;
let fixture: ReturnType<typeof createSettingsFixture>;

beforeEach(() => {
  database = createTestDatabase();
  clock = createFakeClock();
  fixture = createSettingsFixture(database.db, clock);
});
afterEach(() => database.cleanup());

const records = () => database.db.select().from(activityTable);

describe('get', () => {
  it('is off and at 30 minutes with no row', async () => {
    expect(await fixture.autoShutdown.get()).toEqual({ enabled: false, minutes: 30 });
  });

  it('keeps what was saved after the service starts again', async () => {
    await fixture.autoShutdown.update(1, { enabled: true, minutes: 45 });

    expect(await fixture.create().get()).toEqual({ enabled: true, minutes: 45 });
  });

  it('falls back to the default, warns with the key and keeps the row, when the stored value is no longer valid', async () => {
    const invalid = JSON.stringify({ enabled: true, minutes: 12 });
    await database.db
      .insert(settings)
      .values({ key: 'auto_shutdown', value: invalid, updatedAt: clock.now(), updatedBy: null });

    expect(await fixture.autoShutdown.get()).toEqual(DEFAULT_AUTO_SHUTDOWN_SETTINGS);

    expect(
      fixture.lines().some((line) => line.setting === 'auto_shutdown' && line.level === 40),
    ).toBe(true);
    expect((await database.db.select().from(settings))[0]?.value).toBe(invalid);
  });

  it('falls back to the default when the stored text is not even JSON', async () => {
    await database.db
      .insert(settings)
      .values({ key: 'auto_shutdown', value: '{oops', updatedAt: clock.now(), updatedBy: null });

    expect(await fixture.autoShutdown.get()).toEqual(DEFAULT_AUTO_SHUTDOWN_SETTINGS);
  });
});

describe('update', () => {
  it('changes only what was sent and says the before and the after', async () => {
    await fixture.autoShutdown.update(1, { enabled: true });

    const result = await fixture.autoShutdown.update(2, { minutes: 60 });

    expect(result).toMatchObject({
      changed: true,
      previous: { enabled: true, minutes: 30 },
      settings: { enabled: true, minutes: 60 },
    });
  });

  it('records who changed what, from what to what, with the IP', async () => {
    await fixture.autoShutdown.update(7, { enabled: true, minutes: 90 }, '203.0.113.9');

    const [record] = await records();
    expect(record).toMatchObject({
      actorUserId: 7,
      action: 'autoshutdown.changed',
      ip: '203.0.113.9',
    });
    expect(record?.details).toEqual({
      enabled: true,
      minutes: 90,
      previousEnabled: false,
      previousMinutes: 30,
    } satisfies AutoShutdownChangedDetails);
  });

  it('records and publishes once when the same value is sent twice', async () => {
    await fixture.autoShutdown.update(1, { minutes: 60 });
    const again = await fixture.autoShutdown.update(2, { minutes: 60 });

    expect(again.changed).toBe(false);
    expect(await records()).toHaveLength(1);
    expect(fixture.published).toHaveLength(1);
  });

  it('leaves no trace when the values repeat the default', async () => {
    await fixture.autoShutdown.update(1, { enabled: false, minutes: 30 });

    expect(await records()).toEqual([]);
    expect(fixture.published).toEqual([]);
    expect(await database.db.select().from(settings)).toEqual([]);
  });

  it('publishes the whole state in the event', async () => {
    await fixture.autoShutdown.update(1, { enabled: true });

    expect(fixture.published).toEqual([
      {
        type: 'autoshutdown',
        data: {
          settings: { enabled: true, minutes: 30 },
          status: { phase: 'idle' },
          lastIdleStopAt: null,
          serverNow: clock.now().toISOString(),
        },
      },
    ]);
  });

  it('tells the listeners, and a listener that fails does not undo the change', async () => {
    const seen = vi.fn();
    fixture.autoShutdown.onChange(() => {
      throw new Error('boom');
    });
    fixture.autoShutdown.onChange(seen);

    await fixture.autoShutdown.update(1, { minutes: 15 });

    expect(seen).toHaveBeenCalledWith({
      settings: { enabled: false, minutes: 15 },
      previous: { enabled: false, minutes: 30 },
    });
    expect(await fixture.autoShutdown.get()).toEqual({ enabled: false, minutes: 15 });
  });

  it('does not tell a listener that took itself out', async () => {
    const seen = vi.fn();
    fixture.autoShutdown.onChange(seen)();

    await fixture.autoShutdown.update(1, { minutes: 15 });

    expect(seen).not.toHaveBeenCalled();
  });

  it('keeps one line for each person when two changes follow, the last one wins', async () => {
    await Promise.all([
      fixture.autoShutdown.update(1, { minutes: 20 }),
      fixture.autoShutdown.update(2, { minutes: 40 }),
    ]);

    expect(await fixture.autoShutdown.get()).toEqual({ enabled: false, minutes: 40 });
    expect(await records()).toHaveLength(2);
  });

  it.each([
    [{}, { field: 'body', reason: 'empty' }],
    [undefined, { field: 'body', reason: 'empty' }],
    [null, { field: 'body', reason: 'empty' }],
    ['text', { field: 'body', reason: 'wrong_type' }],
    [[], { field: 'body', reason: 'wrong_type' }],
    [{ delay: 30 }, { field: 'body', reason: 'unknown_key' }],
    [
      { minutes: 30, extra: true },
      { field: 'body', reason: 'unknown_key' },
    ],
    [{ minutes: 5 }, { field: 'minutes', reason: 'out_of_range' }],
    [{ minutes: 250 }, { field: 'minutes', reason: 'out_of_range' }],
    [{ minutes: 12 }, { field: 'minutes', reason: 'not_a_step' }],
    [{ minutes: 30.5 }, { field: 'minutes', reason: 'not_a_step' }],
    [{ minutes: '30' }, { field: 'minutes', reason: 'wrong_type' }],
    [{ minutes: null }, { field: 'minutes', reason: 'wrong_type' }],
    [{ enabled: 'true' }, { field: 'enabled', reason: 'wrong_type' }],
  ])('refuses %j with the field and the reason', async (body, details) => {
    const error = await fixture.autoShutdown.update(1, body).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'AUTO_SHUTDOWN_INVALID', details });
    expect(await records()).toEqual([]);
    expect(fixture.published).toEqual([]);
  });
});

describe('last shutdown by inactivity', () => {
  it('is null at first, then the moment recorded, even after a restart', async () => {
    expect(await fixture.autoShutdown.lastIdleStopAt()).toBeNull();

    const at = new Date('2026-12-15T04:10:00.000Z');
    await fixture.autoShutdown.recordIdleStop(at);

    expect(await fixture.create().lastIdleStopAt()).toEqual(at);
    expect((await fixture.autoShutdown.state()).lastIdleStopAt).toBe(at.toISOString());
  });

  it('ignores a stored value that is not a date, with a warning', async () => {
    await database.db.insert(settings).values({
      key: 'auto_shutdown.last_idle_stop',
      value: '"yesterday"',
      updatedAt: clock.now(),
      updatedBy: null,
    });

    expect(await fixture.autoShutdown.lastIdleStopAt()).toBeNull();
    expect(fixture.lines().some((line) => line.setting === 'auto_shutdown.last_idle_stop')).toBe(
      true,
    );
  });
});

describe('state', () => {
  it('follows the switch until the scheduler gives the status', async () => {
    expect((await fixture.autoShutdown.state()).status).toEqual({ phase: 'off' });
    await fixture.autoShutdown.update(1, { enabled: true });
    expect((await fixture.autoShutdown.state()).status).toEqual({ phase: 'idle' });
  });

  it('asks the status source of the scheduler once it is plugged in', async () => {
    fixture.autoShutdown.setStatusSource(() => ({ phase: 'paused' }));

    expect((await fixture.autoShutdown.state()).status).toEqual({ phase: 'paused' });
  });
});
