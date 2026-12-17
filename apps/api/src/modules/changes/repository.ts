import {
  ChangeIntent,
  targetOf,
  type AppliedKey,
  type ChangeSetKind,
  type ChangeSetStatus,
  type ChangeStatus,
} from '@dz/shared';
import { and, asc, eq, gt, gte, inArray, sql } from 'drizzle-orm';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type Db } from '../../platform/db';
import { type Logger } from '../../platform/logger';
import { changes, changeSets, type ChangeRow } from './schema';

// The set that gathers the pending changes, until applying closes it.
export interface OpenSet {
  id: number;
  status: Extract<ChangeSetStatus, 'pending' | 'applying'>;
  createdAt: Date;
  // Filled when applying starts.
  appliedKeys: AppliedKey[] | null;
  // The operation that is applying it (or applied it).
  operationId: number | null;
}

// A set that was applied, with its changes, to tell what an undo would take back.
export interface AppliedSet {
  id: number;
  kind: ChangeSetKind;
  appliedAt: Date;
  appliedKeys: AppliedKey[];
  changes: ChangeRecord[];
}

export interface ChangeRecord {
  id: number;
  changeSetId: number;
  intent: ChangeIntent;
  target: string;
  // The name is resolved by whoever shows it (ADR-0002: no join with the users of another module).
  authorUserId: number;
  status: ChangeStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  // NULL is the System.
  resolvedByUserId: number | null;
  replacedBy: number | null;
}

// Every change of state is conditional (`WHERE status = ...`), so two requests never change the
// same row twice: what a method returns tells whether it was this call that changed it.
export interface ChangesRepository {
  getOpenSet(): Promise<OpenSet | null>;
  // Puts the change in the open set, creating it if there is none, in one transaction. A set that
  // is `applying` takes no more changes: CONFLICT. The pending changes in `replaces` are discarded
  // in the same transaction, marked as replaced by the new one; `replaced` tells which ones were
  // still pending to be.
  addChange(
    intent: ChangeIntent,
    authorUserId: number,
    replaces?: readonly number[],
  ): Promise<{ changeId: number; setId: number; replaced: number[] }>;
  // Several changes of one request, all or none, in one transaction and one set (created if there
  // is none). Each entry takes the place of its own `replaces`; `replaced` tells which of them were
  // still pending to be.
  addChanges(
    entries: readonly { intent: ChangeIntent; replaces?: readonly number[] }[],
    authorUserId: number,
  ): Promise<{ setId: number; added: { changeId: number; replaced: number[] }[] }>;
  // Any change, of any state: null when there is none with this id.
  getChange(changeId: number): Promise<ChangeRecord | null>;
  // The changes of the open set that wait to be applied, oldest first.
  listPending(): Promise<ChangeRecord[]>;
  // pending -> applying, with the keys the application will change and the operation that does it
  // (a restart of the API finds it there). False if it is not pending.
  markApplying(setId: number, appliedKeys: AppliedKey[], operationId: number): Promise<boolean>;
  // Saves the keys of an application that is being redone (a first attempt wrote one file and not
  // the other): applying -> applying, with the keys merged by the caller. False if it was not
  // applying.
  updateApplying(setId: number, appliedKeys: AppliedKey[], operationId: number): Promise<boolean>;
  // applying -> pending, when the application did not happen or has to be redone. `keep` are the
  // keys that were written already: they stay saved, so the next attempt keeps their `previous`.
  // False if it was not applying.
  reopen(setId: number, keep?: readonly AppliedKey[]): Promise<boolean>;
  // applying -> applied, and its pending changes with it. False if it was not applying.
  markApplied(setId: number, operationId: number): Promise<boolean>;
  // Discards the ones that are still pending in a set that is still pending; returns how many.
  // A set left with nothing pending is discarded too.
  markDiscarded(changeIds: readonly number[], userId: number): Promise<number>;
  // The install changes of these Workshop items that wait or were applied, oldest first (what a
  // discarded or taken-back one said does not count).
  listInstalls(workshopIds: readonly string[]): Promise<ChangeRecord[]>;
  // The changes applied from `time` on, oldest first.
  listAppliedSince(time: Date): Promise<ChangeRecord[]>;
  // For each option of the world, the last `sandbox.set` that was applied (an undone one does not
  // count), oldest first.
  listLastSandboxApplied(): Promise<ChangeRecord[]>;
  // The sets still `applied` after `since` (all of them when null), oldest first.
  listAppliedSets(since: Date | null): Promise<AppliedSet[]>;
  // One transaction: the sets in `undoOf` become `rolled_back` (and their changes), and an `undo`
  // set is born `applied` with the keys it restored. NOTHING_TO_UNDO if one of them is not
  // `applied` any more, and then nothing changes. Returns the id of the undo set.
  createUndoSet(input: {
    undoOf: readonly number[];
    appliedKeys: AppliedKey[];
    operationId: number;
  }): Promise<number>;
}

export interface ChangesRepositoryDeps {
  clock: Clock;
  logger: Pick<Logger, 'error'>;
}

export function createChangesRepository(
  db: Db,
  { clock, logger }: ChangesRepositoryDeps,
): ChangesRepository {
  // A row that does not pass the schema is a bug (a version that changed it), never a request:
  // it is logged by id, without its content, and stops what was reading it.
  function toRecord(row: ChangeRow): ChangeRecord {
    const intent = ChangeIntent.safeParse(row.data);
    if (!intent.success) {
      logger.error({ changeId: row.id }, 'a stored change does not match its schema');
      throw new Error(`The stored change ${row.id} does not match its schema`);
    }
    return {
      id: row.id,
      changeSetId: row.changeSetId,
      intent: intent.data,
      target: row.target,
      authorUserId: row.authorUserId,
      status: row.status,
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt,
      resolvedByUserId: row.resolvedByUserId,
      replacedBy: row.replacedBy,
    };
  }

  const openStatuses = ['pending', 'applying'] as const;

  // The driver is synchronous, so the body of a transaction is too: BEGIN and COMMIT with no
  // other statement of this process in between. What it throws comes out as a rejected promise.
  function attempt<T>(work: () => T): Promise<T> {
    return new Promise((resolve) => {
      resolve(work());
    });
  }

  function addChanges(
    entries: Parameters<ChangesRepository['addChanges']>[0],
    authorUserId: number,
  ): ReturnType<ChangesRepository['addChanges']> {
    return attempt(() =>
      db.transaction((tx) => {
        const intents = entries.map((entry) => ChangeIntent.parse(entry.intent));
        const now = clock.now();
        const open = tx
          .select({ id: changeSets.id, status: changeSets.status })
          .from(changeSets)
          .where(inArray(changeSets.status, openStatuses))
          .limit(1)
          .all()[0];
        if (open && open.status !== 'pending') {
          throw new AppError('CONFLICT', 'The pending changes are being applied');
        }

        const setId =
          open?.id ??
          tx
            .insert(changeSets)
            .values({ status: 'pending', kind: 'normal', createdAt: now })
            .returning({ id: changeSets.id })
            .all()[0]?.id;
        if (setId === undefined) throw new Error('the change set was not saved');

        const added = intents.map((intent, index) => {
          const row = tx
            .insert(changes)
            .values({
              changeSetId: setId,
              intent: intent.type,
              data: intent,
              target: targetOf(intent),
              authorUserId,
              status: 'pending',
              createdAt: now,
            })
            .returning({ id: changes.id })
            .all()[0];
          if (!row) throw new Error('the change was not saved');

          const replaces = entries[index]?.replaces ?? [];
          const replaced =
            replaces.length === 0
              ? []
              : tx
                  .update(changes)
                  .set({
                    status: 'discarded',
                    resolvedAt: now,
                    resolvedByUserId: authorUserId,
                    replacedBy: row.id,
                  })
                  .where(
                    and(
                      inArray(changes.id, [...replaces]),
                      eq(changes.changeSetId, setId),
                      eq(changes.status, 'pending'),
                    ),
                  )
                  .returning({ id: changes.id })
                  .all()
                  .map((discarded) => discarded.id);
          return { changeId: row.id, replaced };
        });
        return { setId, added };
      }),
    );
  }

  return {
    async getOpenSet() {
      const [row] = await db
        .select()
        .from(changeSets)
        .where(inArray(changeSets.status, openStatuses))
        .limit(1);
      if (!row) return null;
      return {
        id: row.id,
        status: row.status as OpenSet['status'],
        createdAt: row.createdAt,
        appliedKeys: row.appliedKeys,
        operationId: row.operationId,
      };
    },

    addChange(input, authorUserId, replaces = []) {
      return addChanges([{ intent: input, replaces }], authorUserId).then(
        ({ setId, added: [first] }) => {
          if (!first) throw new Error('the change was not saved');
          return { ...first, setId };
        },
      );
    },

    addChanges,

    async getChange(changeId) {
      const [row] = await db.select().from(changes).where(eq(changes.id, changeId)).limit(1);
      return row ? toRecord(row) : null;
    },

    async listPending() {
      const rows = await db
        .select({ change: changes })
        .from(changes)
        .innerJoin(changeSets, eq(changes.changeSetId, changeSets.id))
        .where(and(eq(changes.status, 'pending'), inArray(changeSets.status, openStatuses)))
        .orderBy(asc(changes.id));
      return rows.map(({ change }) => toRecord(change));
    },

    async markApplying(setId, appliedKeys, operationId) {
      const rows = await db
        .update(changeSets)
        .set({ status: 'applying', appliedKeys, operationId })
        .where(and(eq(changeSets.id, setId), eq(changeSets.status, 'pending')))
        .returning({ id: changeSets.id });
      return rows.length > 0;
    },

    async updateApplying(setId, appliedKeys, operationId) {
      const rows = await db
        .update(changeSets)
        .set({ appliedKeys, operationId })
        .where(and(eq(changeSets.id, setId), eq(changeSets.status, 'applying')))
        .returning({ id: changeSets.id });
      return rows.length > 0;
    },

    async reopen(setId, keep = []) {
      const rows = await db
        .update(changeSets)
        .set({
          status: 'pending',
          appliedKeys: keep.length === 0 ? null : [...keep],
          operationId: null,
        })
        .where(and(eq(changeSets.id, setId), eq(changeSets.status, 'applying')))
        .returning({ id: changeSets.id });
      return rows.length > 0;
    },

    markApplied(setId, operationId) {
      return attempt(() =>
        db.transaction((tx) => {
          const now = clock.now();
          const rows = tx
            .update(changeSets)
            .set({ status: 'applied', operationId, appliedAt: now })
            .where(and(eq(changeSets.id, setId), eq(changeSets.status, 'applying')))
            .returning({ id: changeSets.id })
            .all();
          if (rows.length === 0) return false;

          tx.update(changes)
            .set({ status: 'applied', resolvedAt: now })
            .where(and(eq(changes.changeSetId, setId), eq(changes.status, 'pending')))
            .run();
          return true;
        }),
      );
    },

    markDiscarded(changeIds, userId) {
      if (changeIds.length === 0) return Promise.resolve(0);
      return attempt(() =>
        db.transaction((tx) => {
          const now = clock.now();
          const discarded = tx
            .update(changes)
            .set({ status: 'discarded', resolvedAt: now, resolvedByUserId: userId })
            .where(
              and(
                inArray(changes.id, [...changeIds]),
                eq(changes.status, 'pending'),
                // Never one of a set that is already being applied.
                inArray(
                  changes.changeSetId,
                  tx
                    .select({ id: changeSets.id })
                    .from(changeSets)
                    .where(eq(changeSets.status, 'pending')),
                ),
              ),
            )
            .returning({ setId: changes.changeSetId })
            .all();

          // A set whose changes were all discarded has nothing left to apply.
          for (const setId of new Set(discarded.map((row) => row.setId))) {
            const stillPending = tx
              .select({ id: changes.id })
              .from(changes)
              .where(and(eq(changes.changeSetId, setId), eq(changes.status, 'pending')))
              .limit(1)
              .all();
            if (stillPending.length > 0) continue;
            tx.update(changeSets)
              .set({ status: 'discarded' })
              .where(and(eq(changeSets.id, setId), eq(changeSets.status, 'pending')))
              .run();
          }
          return discarded.length;
        }),
      );
    },

    async listAppliedSets(since) {
      const sets = await db
        .select()
        .from(changeSets)
        .where(
          and(
            eq(changeSets.status, 'applied'),
            since === null ? undefined : gt(changeSets.appliedAt, since),
          ),
        )
        .orderBy(asc(changeSets.id));
      if (sets.length === 0) return [];
      const rows = await db
        .select()
        .from(changes)
        .where(
          and(
            inArray(
              changes.changeSetId,
              sets.map((set) => set.id),
            ),
            eq(changes.status, 'applied'),
          ),
        )
        .orderBy(asc(changes.id));
      return sets.map((set) => ({
        id: set.id,
        kind: set.kind,
        appliedAt: set.appliedAt ?? set.createdAt,
        appliedKeys: set.appliedKeys ?? [],
        changes: rows.filter((row) => row.changeSetId === set.id).map(toRecord),
      }));
    },

    createUndoSet({ undoOf, appliedKeys, operationId }) {
      return attempt(() =>
        db.transaction((tx) => {
          const now = clock.now();
          const rolledBack = tx
            .update(changeSets)
            .set({ status: 'rolled_back' })
            .where(and(inArray(changeSets.id, [...undoOf]), eq(changeSets.status, 'applied')))
            .returning({ id: changeSets.id })
            .all();
          if (rolledBack.length !== new Set(undoOf).size) {
            throw new AppError('NOTHING_TO_UNDO', 'The changes were already taken back');
          }
          tx.update(changes)
            .set({ status: 'rolled_back' })
            .where(and(inArray(changes.changeSetId, [...undoOf]), eq(changes.status, 'applied')))
            .run();
          const row = tx
            .insert(changeSets)
            .values({
              status: 'applied',
              kind: 'undo',
              undoOf: [...undoOf],
              operationId,
              appliedKeys,
              createdAt: now,
              appliedAt: now,
            })
            .returning({ id: changeSets.id })
            .all()[0];
          if (!row) throw new Error('the undo set was not saved');
          return row.id;
        }),
      );
    },

    async listInstalls(workshopIds) {
      if (workshopIds.length === 0) return [];
      const rows = await db
        .select()
        .from(changes)
        .where(
          and(
            eq(changes.intent, 'mod.install'),
            inArray(changes.status, ['pending', 'applied']),
            inArray(
              changes.target,
              workshopIds.map((id) => `mod:${id}`),
            ),
          ),
        )
        .orderBy(asc(changes.id));
      return rows.map(toRecord);
    },

    async listLastSandboxApplied() {
      const latest = db
        .select({ id: sql<number>`max(${changes.id})` })
        .from(changes)
        .where(and(eq(changes.intent, 'sandbox.set'), eq(changes.status, 'applied')))
        .groupBy(changes.target);
      const rows = await db
        .select()
        .from(changes)
        .where(inArray(changes.id, latest))
        .orderBy(asc(changes.id));
      return rows.map(toRecord);
    },

    async listAppliedSince(time) {
      const rows = await db
        .select()
        .from(changes)
        .where(and(eq(changes.status, 'applied'), gte(changes.resolvedAt, time)))
        .orderBy(asc(changes.id));
      return rows.map(toRecord);
    },
  };
}
