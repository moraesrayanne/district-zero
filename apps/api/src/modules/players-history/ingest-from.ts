import { type Clock } from '../../platform/clock';

export const INGEST_FROM_KEY = 'players-history.ingest-from';

// The part of the settings table this module uses; the repository of the settings fits it.
export interface IngestFromStore {
  change(
    key: string,
    decide: (current: string | null) => string | null,
    write: { at: Date; by: number | null },
  ): Promise<{ previous: string | null; current: string | null }>;
}

export interface IngestFrom {
  // The instant the history was turned on. The first call writes it; the others read it back.
  get(): Promise<Date | null>;
}

// Nothing before this instant is ever imported: the file of the game holds the past of players who
// never knew their visits would be kept. A value that is not a date is written again.
export function createIngestFrom(deps: { store: IngestFromStore; clock: Clock }): IngestFrom {
  const { store, clock } = deps;

  return {
    async get() {
      const now = clock.now();
      const { current } = await store.change(
        INGEST_FROM_KEY,
        (value) => (value !== null && !Number.isNaN(Date.parse(value)) ? null : now.toISOString()),
        { at: now, by: null },
      );
      if (current === null) return null;
      return new Date(current);
    },
  };
}
