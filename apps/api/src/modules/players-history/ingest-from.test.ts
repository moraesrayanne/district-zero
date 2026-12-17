import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSettingsRepository } from '../auto-shutdown';
import { createFakeClock } from '../../platform/clock';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { INGEST_FROM_KEY, createIngestFrom } from './ingest-from';

const ACTIVATION = new Date('2026-12-10T10:00:00.000Z');

let database: TestDatabase;
const clock = createFakeClock(ACTIVATION);

beforeEach(() => {
  database = createTestDatabase();
  clock.set(ACTIVATION);
});

afterEach(() => {
  database.cleanup();
});

const build = () => {
  const store = createSettingsRepository(database.db);
  return { store, ingestFrom: createIngestFrom({ store, clock }) };
};

describe('ingestFrom', () => {
  it('is the instant of the first call, so the past is never imported', async () => {
    const { ingestFrom } = build();

    expect(await ingestFrom.get()).toEqual(ACTIVATION);
  });

  it('stays the same on the next calls and after a restart', async () => {
    await build().ingestFrom.get();
    clock.set(new Date('2026-12-20T10:00:00.000Z'));

    expect(await build().ingestFrom.get()).toEqual(ACTIVATION);
  });

  it('writes the instant again when the stored value is not a date', async () => {
    const { store, ingestFrom } = build();
    await store.change(INGEST_FROM_KEY, () => 'not a date', { at: ACTIVATION, by: null });

    expect(await ingestFrom.get()).toEqual(ACTIVATION);
  });
});
