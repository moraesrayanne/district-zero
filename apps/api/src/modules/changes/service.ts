import {
  type ChangeIntent,
  ModChangeIntent,
  targetOf,
  titleOf,
  type Author,
  type ChangeWarning,
  type ModInstallIntent,
  type PendingChange,
  type PendingSetting,
  type ServerIniAppliedKey,
  type SubmitResult,
  type UndoPreviewResponse,
} from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { IniError, readModLines, replaceModLines, type ModLines } from '../../core/ini';
import { applyIntents, ModOrderError, type ModIntent } from '../../core/mod-order';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import {
  type ControllerPort,
  type Executor,
  type OperationContext,
  type Supervisor,
} from '../server';
import { type EventBus } from '../../platform/events';
import { type AppliedSet, type ChangeRecord, type ChangesRepository } from './repository';
import { type FileCopy, type ServerCycle, type ServerFiles, type UserNames } from './ports';

const FILE = 'serverIni';
// What goes into the Atividade is a summary: the list of a big set does not fit its 4 KB.
const DETAILS_LIST_MAX = 25;
// A discard lists the changes with their titles: fewer and shorter, to stay under the 4 KB.
const DISCARD_LIST_MAX = 15;
const DISCARD_TITLE_MAX = 40;

const LIST_KEYS = [
  ['mods', 'Mods'],
  ['workshopItems', 'WorkshopItems'],
  ['map', 'Map'],
] as const;

export interface ApplyOptions {
  // A copy of the file even when nothing is written (the restart cycle, architecture 4.4).
  snapshot?: boolean;
}

type UserAuthor = Extract<Author, { kind: 'user' }>;

export interface SubmitOptions {
  // Takes the place of the pending change of another person on the same target, instead of
  // being refused with CHANGE_CONFLICT.
  replace?: boolean;
}

export interface ChangesService {
  // Writes now with the server off, or keeps the change as pending in any other state. A write
  // that fails saves nothing: the change is discarded and the error is the one of the operation.
  // A pending change of another person on the same target is CHANGE_CONFLICT (with the author)
  // unless `replace`; one of the same person is replaced by the new one.
  submit(
    intent: ChangeIntent,
    actor: Author,
    ip?: string,
    options?: SubmitOptions,
  ): Promise<SubmitResult>;
  // The changes of the open set, oldest first, each with its author.
  list(): Promise<PendingChange[]>;
  // The Mod IDs of the installs applied from `since` on (resolved at that time or later): which
  // mods are new for the check of the next start.
  installedModIdsSince(since: Date): Promise<string[]>;
  // The last install intent of each Workshop item, from a change that waits or was applied: what
  // the installed list knows about an item that is not on the disk yet.
  installsOf(workshopIds: readonly string[]): Promise<Map<string, ModInstallIntent>>;
  // NOT_FOUND for an id that does not exist; CHANGE_NOT_PENDING for one that is not pending any
  // more or whose set is being applied.
  discard(changeId: number, actor: UserAuthor): Promise<void>;
  // All the pending ones, in one transaction; how many. CHANGE_NOT_PENDING while it is applying.
  discardAll(actor: UserAuthor): Promise<number>;
  // What undoing would do: the sets applied since the last start that reached On, and only in
  // "Falhou ao ligar". Key names and titles, never values of the file.
  undoPreview(): Promise<UndoPreviewResponse>;
  // Puts the lines of the last cycle back as they were before it and starts the server again, in
  // one operation of the executor; answers as soon as it is running. INVALID_SERVER_STATE outside
  // "Falhou ao ligar"; NOTHING_TO_UNDO with no set to take back (an undo is not undone).
  undo(actor: UserAuthor, ip?: string): Promise<{ operationId: number }>;
  // Applies the pending changes on the file as it is now. Only from inside an operation of the
  // executor (it has the slot and the backup lock), with the container stopped: it checks that
  // again with the controller and writes nothing otherwise.
  applyPending(
    context: OperationContext,
    options?: ApplyOptions,
  ): Promise<{ warnings: ChangeWarning[]; copyCreatedAt?: Date }>;
  // At the start of the API: a set left `applying` becomes applied if the file already has what
  // was going to be written, and goes back to pending if not.
  resume(): Promise<void>;
  // For the alerts (E9-03).
  hasPending(): Promise<boolean>;
  // What the Mundo screen shows next to each option: the pending `sandbox.set` of anyone and the
  // last one that was applied, by key. Read only.
  sandboxOverview(): Promise<SandboxOverview>;
}

export interface SandboxOverview {
  pending: Map<string, PendingSetting>;
  lastChange: Map<string, { author: Author; at: string }>;
}

export interface ChangesServiceDeps {
  repository: ChangesRepository;
  files: ServerFiles;
  users: UserNames;
  cycle: ServerCycle;
  controller: Pick<ControllerPort, 'getState'>;
  supervisor: Pick<Supervisor, 'state'>;
  executor: Pick<Executor, 'runExclusive' | 'recover'>;
  activity: Pick<ActivityService, 'record'>;
  events: Pick<EventBus, 'publish'>;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

type AppliedKey = ServerIniAppliedKey;

// The options of the world are written by their own task (E12-15); until then this service only
// plans and writes what changes the district.ini.
function modIntentsOf(changes: readonly ChangeRecord[]): ModChangeIntent[] {
  return changes.flatMap(({ intent }) => (intent.type === 'sandbox.set' ? [] : [intent]));
}

// What the Atividade keeps to say what a change was about.
function aboutOf(intent: ChangeIntent): Record<string, string> {
  return intent.type === 'sandbox.set' ? { key: intent.key } : { workshopId: intent.workshopId };
}

function toModIntent(intent: ModChangeIntent): ModIntent {
  if (intent.type === 'mod.install') {
    return {
      kind: 'mod.install',
      workshopId: intent.workshopId,
      modIds: intent.modIds,
      maps: intent.maps,
      requires: intent.requires,
    };
  }
  return {
    kind: 'mod.remove',
    workshopId: intent.workshopId,
    modIds: intent.modIds,
    maps: intent.maps,
  };
}

const join = (items: readonly string[]) => items.join(';');
const LIST_OF_KEY: Record<AppliedKey['key'], keyof ModLines> = {
  Mods: 'mods',
  WorkshopItems: 'workshopItems',
  Map: 'map',
};

function changedKeys(before: ModLines, after: ModLines): AppliedKey[] {
  return LIST_KEYS.flatMap(([list, key]) => {
    const previous = join(before[list]);
    const applied = join(after[list]);
    return previous === applied ? [] : [{ file: FILE, key, previous, applied } as const];
  });
}

// What the file says is never put in a message: only which key and which line.
function fileProblem(error: unknown): unknown {
  if (error instanceof IniError) {
    if (error.code === 'INI_INVALID_VALUE') {
      return new AppError(
        'PENDING_CHANGES_INVALID',
        'A pending change has a value the file refuses',
        {
          details: error.details,
        },
      );
    }
    return new AppError('SERVER_INI_INVALID', 'The file of the server cannot be changed safely', {
      details: { reason: error.code, ...error.details },
    });
  }
  if (error instanceof ModOrderError) {
    return new AppError('PENDING_CHANGES_INVALID', error.message, {
      details: { reason: error.code, workshopIds: error.workshopIds },
    });
  }
  return error;
}

type Decision =
  | { kind: 'conflict'; with: ChangeRecord }
  | { kind: 'cancel'; changes: [ChangeRecord, ...ChangeRecord[]] }
  | { kind: 'add'; replaces: ChangeRecord[] };

// What a new change does to the pending ones on the same target. Pure.
function decide(
  intent: ChangeIntent,
  authorId: number,
  replace: boolean,
  pending: readonly ChangeRecord[],
): Decision {
  const same = pending.filter((change) => change.target === targetOf(intent));
  const others = same.filter((change) => change.authorUserId !== authorId);
  const [firstOther] = others;
  if (firstOther && !replace) return { kind: 'conflict', with: firstOther };

  // Removing what an install of the same person still waits to put there: the install is only
  // taken back, nothing is left to remove.
  const [first, ...rest] = same.filter(
    (change) => change.authorUserId === authorId && change.intent.type === 'mod.install',
  );
  if (intent.type === 'mod.remove' && first && others.length === 0) {
    return { kind: 'cancel', changes: [first, ...rest] };
  }
  return { kind: 'add', replaces: same };
}

function summaryOf(change: ChangeRecord) {
  return {
    id: change.id,
    ...aboutOf(change.intent),
    type: change.intent.type,
    title: titleOf(change.intent).slice(0, DISCARD_TITLE_MAX),
    authorId: change.authorUserId,
  };
}

interface UndoPlan {
  sets: AppliedSet[];
  // Per key: the value of before the cycle (the oldest `previous`) and the last one written.
  keys: { key: AppliedKey['key']; restore: string; lastApplied: string }[];
}

const KEY_NAMES: AppliedKey['key'][] = ['Mods', 'WorkshopItems', 'Map'];

// Pure. An undo set in the cycle means that one was done already: it is not undone.
function undoPlanOf(sets: readonly AppliedSet[]): UndoPlan | null {
  if (sets.some((set) => set.kind === 'undo')) return null;
  const touching = sets.filter((set) => set.appliedKeys.length > 0);
  const keys = KEY_NAMES.flatMap((name) => {
    const values = touching.flatMap((set) =>
      set.appliedKeys.filter((key) => key.file === FILE && key.key === name),
    );
    const oldest = values[0];
    const newest = values.at(-1);
    return oldest && newest
      ? [{ key: name, restore: oldest.previous, lastApplied: newest.applied }]
      : [];
  });
  return keys.length === 0 ? null : { sets: [...touching], keys };
}

type Placed =
  | { kind: 'added'; changeId: number; warnings: ChangeWarning[] }
  | { kind: 'cancelled'; changeId: number };

interface Plan {
  keys: AppliedKey[];
  text: string;
  warnings: ChangeWarning[];
}

// Pure: the same file and the same changes give the same plan.
function plan(text: string, pending: readonly ChangeRecord[]): Plan {
  try {
    const current = readModLines(text);
    const { lines, warnings } = applyIntents(current, modIntentsOf(pending).map(toModIntent));
    return { keys: changedKeys(current, lines), text: replaceModLines(text, lines), warnings };
  } catch (error) {
    throw fileProblem(error);
  }
}

export function createChangesService({
  repository,
  files,
  users,
  cycle,
  controller,
  supervisor,
  executor,
  activity,
  events,
  logger,
}: ChangesServiceDeps): ChangesService {
  // One decision at a time: two requests never both see "no one has this target" and add it.
  let tail: Promise<unknown> = Promise.resolve();
  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = tail.then(work, work);
    tail = run.catch(() => undefined);
    return run;
  }

  // The name is resolved here, and not joined in the query (ADR-0002).
  async function authorsOf(ids: readonly number[]): Promise<Map<number, UserAuthor>> {
    const unique = [...new Set(ids)];
    const names = unique.length === 0 ? new Map<number, string>() : await users.usernamesOf(unique);
    return new Map(
      unique.map((id) => [id, { kind: 'user', id, name: names.get(id) ?? `Usuário ${id}` }]),
    );
  }

  async function conflictOf(change: ChangeRecord): Promise<AppError> {
    const author = (await authorsOf([change.authorUserId])).get(change.authorUserId);
    return new AppError('CHANGE_CONFLICT', 'Another person already has a pending change here', {
      details: { changeId: change.id, author },
    });
  }

  async function recordDiscarded(actor: UserAuthor, discarded: readonly ChangeRecord[]) {
    await record({
      actor: actor.id,
      action: 'changes.discarded',
      details: {
        count: discarded.length,
        changes: discarded.slice(0, DISCARD_LIST_MAX).map(summaryOf),
      },
    });
  }

  async function publishCount() {
    const pendingCount = (await repository.listPending()).length;
    events.publish({ type: 'changes', data: { pendingCount } });
  }

  async function record(input: Parameters<ActivityService['record']>[0]) {
    try {
      await activity.record(input);
    } catch (error) {
      logger.error({ err: error }, 'could not record the activity of the changes');
    }
  }

  // The supervisor may be wrong (the game started outside the dashboard): the container decides.
  async function assertStopped() {
    let running: boolean;
    try {
      running = (await controller.getState()).running;
    } catch {
      throw new AppError('CONTROLLER_UNAVAILABLE', 'The controller did not answer');
    }
    if (running) {
      throw new AppError('SERVER_NOT_STOPPED', 'The server is running, so nothing was written');
    }
  }

  // Back to pending, so nothing stays blocked behind a set that is not being applied any more.
  async function reopen(setId: number) {
    try {
      await repository.reopen(setId);
    } catch (error) {
      logger.error({ err: error, setId }, 'could not take the change set back to pending');
    }
  }

  type Attempt = { done: Plan & { wrote: boolean; copyCreatedAt?: Date } } | { fileChanged: true };

  async function attemptApply(
    context: OperationContext,
    pending: readonly ChangeRecord[],
  ): Promise<Attempt> {
    const file = await files.readConfigFile(FILE);
    const result = plan(file.text, pending);
    // All the pending changes are in the one open set.
    const setId = (pending[0] as ChangeRecord).changeSetId;

    // Marked before the write: a restart of the API in between finds the set `applying`, with the
    // keys, and compares them with the file.
    if (!(await repository.markApplying(setId, result.keys, context.operationId))) {
      throw new AppError('CONFLICT', 'The pending changes were taken by another application');
    }
    if (result.keys.length === 0) return { done: { ...result, wrote: false } };

    let copy: FileCopy;
    try {
      copy = await files.replaceConfigFile(FILE, {
        expectedSha256: file.sha256,
        text: result.text,
      });
    } catch (error) {
      await reopen(setId);
      if (error instanceof AppError && error.code === 'FILE_CHANGED') return { fileChanged: true };
      throw error;
    }
    return { done: { ...result, wrote: true, copyCreatedAt: copy.createdAt } };
  }

  async function applyPending(
    context: OperationContext,
    options: ApplyOptions = {},
  ): Promise<{ warnings: ChangeWarning[]; copyCreatedAt?: Date }> {
    const pending = await repository.listPending();
    const snapshot = options.snapshot === true;
    if (pending.length === 0 && !snapshot) return { warnings: [] };

    await assertStopped();
    if (pending.length === 0) {
      await files.snapshot(FILE, 'restart');
      return { warnings: [] };
    }

    // The game or a person may have changed the file between the read and the write: once more
    // from the new content, as the pending changes are intents and not text.
    let attempt = await attemptApply(context, pending);
    if ('fileChanged' in attempt) attempt = await attemptApply(context, pending);
    if ('fileChanged' in attempt) {
      throw new AppError('FILE_CHANGED', 'The file changed again while it was being written');
    }
    const { wrote, keys, warnings, copyCreatedAt } = attempt.done;

    const setId = (pending[0] as ChangeRecord).changeSetId;
    if (!(await repository.markApplied(setId, context.operationId))) {
      throw new Error('the change set was not applying when it was closed');
    }
    // A write already made a copy of the old content.
    if (snapshot && !wrote) await files.snapshot(FILE, 'restart');

    logger.info({ operationId: context.operationId, changes: pending.length, wrote }, 'applied');
    await record({
      actor: context.requestedBy.kind === 'user' ? context.requestedBy.id : 'system',
      action: 'changes.applied',
      details: {
        operationId: context.operationId,
        changes: pending.length,
        keys: keys.map((key) => key.key),
        mods: pending
          .slice(0, DETAILS_LIST_MAX)
          .map((change) => ({ ...aboutOf(change.intent), type: change.intent.type })),
        authors: [...new Set(pending.map((change) => change.authorUserId))].slice(
          0,
          DETAILS_LIST_MAX,
        ),
      },
    });
    await publishCount();
    return { warnings, ...(copyCreatedAt ? { copyCreatedAt } : {}) };
  }

  function place(intent: ChangeIntent, actor: UserAuthor, replace: boolean): Promise<Placed> {
    return exclusive(async () => {
      const pending = await repository.listPending();
      const decision = decide(intent, actor.id, replace, pending);
      if (decision.kind === 'conflict') throw await conflictOf(decision.with);

      if (decision.kind === 'cancel') {
        const ids = decision.changes.map((change) => change.id);
        if ((await repository.markDiscarded(ids, actor.id)) === 0) {
          throw new AppError('CONFLICT', 'The pending changes are being applied');
        }
        await recordDiscarded(actor, decision.changes);
        await publishCount();
        return { kind: 'cancelled', changeId: decision.changes[0].id };
      }

      const { changeId, replaced } = await repository.addChange(
        intent,
        actor.id,
        decision.replaces.map((change) => change.id),
      );
      for (const old of decision.replaces) {
        // Taking the place of one's own pending change is not worth a line in the Atividade.
        if (!replaced.includes(old.id) || old.authorUserId === actor.id) continue;
        await record({
          actor: actor.id,
          action: 'changes.replaced',
          details: {
            replaced: summaryOf(old),
            replacedBy: {
              id: changeId,
              ...aboutOf(intent),
              type: intent.type,
              title: titleOf(intent).slice(0, DISCARD_TITLE_MAX),
              authorId: actor.id,
            },
          },
        });
      }

      const otherIds = pending
        .filter((change) => change.authorUserId !== actor.id && !replaced.includes(change.id))
        .map((change) => change.authorUserId);
      const authors = [...(await authorsOf(otherIds)).values()];
      const [first, ...rest] = authors;
      const warnings: ChangeWarning[] = first
        ? [{ code: 'OTHER_USER_PENDING', authors: [first, ...rest] }]
        : [];
      return { kind: 'added', changeId, warnings };
    });
  }

  async function savePending(
    intent: ChangeIntent,
    actor: UserAuthor,
    replace: boolean,
  ): Promise<SubmitResult> {
    const placed = await place(intent, actor, replace);
    if (placed.kind === 'cancelled') {
      return { result: 'discarded', changeId: placed.changeId, warnings: [] };
    }
    await record({
      actor: actor.id,
      action: 'changes.created',
      details: {
        changeId: placed.changeId,
        type: intent.type,
        ...aboutOf(intent),
        title: titleOf(intent),
      },
    });
    await publishCount();
    return { result: 'pending', changeId: placed.changeId, warnings: placed.warnings };
  }

  async function writeNow(
    intent: ChangeIntent,
    actor: UserAuthor,
    ip: string | undefined,
    replace: boolean,
  ): Promise<SubmitResult> {
    // Refused before the slot is taken, so a conflict does not leave a failed operation behind.
    const early = decide(intent, actor.id, replace, await repository.listPending());
    if (early.kind === 'conflict') throw await conflictOf(early.with);

    const state: {
      changeId?: number;
      cancelledId?: number;
      failure?: unknown;
      warnings: ChangeWarning[];
      copyCreatedAt?: Date;
    } = { warnings: [] };
    const handle = await executor.runExclusive(
      'write',
      { author: actor, ...(ip === undefined ? {} : { ip }) },
      [
        {
          name: 'write',
          run: async (context) => {
            try {
              const placed = await place(intent, actor, replace);
              if (placed.kind === 'cancelled') {
                state.cancelledId = placed.changeId;
                return;
              }
              state.changeId = placed.changeId;
              const applied = await applyPending(context);
              state.warnings = [...placed.warnings, ...applied.warnings];
              state.copyCreatedAt = applied.copyCreatedAt;
            } catch (error) {
              state.failure = error;
              throw error;
            }
          },
        },
      ],
    );
    const outcome = await handle.finished;

    if (outcome.status === 'succeeded' && state.cancelledId !== undefined) {
      return { result: 'discarded', changeId: state.cancelledId, warnings: [] };
    }
    if (outcome.status === 'succeeded' && state.changeId !== undefined) {
      return {
        result: 'applied',
        changeId: state.changeId,
        warnings: state.warnings,
        ...(state.copyCreatedAt ? { copyCreatedAt: state.copyCreatedAt.toISOString() } : {}),
      };
    }
    // A request that fails saves nothing: the change does not stay behind as a pending one.
    if (state.changeId !== undefined) {
      await repository.markDiscarded([state.changeId], actor.id).catch((error: unknown) => {
        logger.error({ err: error }, 'could not discard the change of a write that failed');
      });
      await publishCount();
    }
    if (state.failure instanceof Error) throw state.failure;
    throw new AppError('INTERNAL_ERROR', 'The write did not finish');
  }

  async function planUndo(): Promise<UndoPlan | null> {
    return undoPlanOf(await repository.listAppliedSets(await cycle.lastReachedOn()));
  }

  // With the container stopped: the lines go back to what they were before the cycle, whatever
  // they are now (an edit made outside is recorded, not refused).
  async function restoreLines(context: OperationContext) {
    await assertStopped();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const plan = await planUndo();
      if (!plan) throw new AppError('NOTHING_TO_UNDO', 'There is nothing to undo');
      const file = await files.readConfigFile(FILE);

      let text: string;
      let current: ModLines;
      try {
        current = readModLines(file.text);
        const next = { ...current };
        for (const { key, restore } of plan.keys) {
          next[LIST_OF_KEY[key]] = restore === '' ? [] : restore.split(';');
        }
        text = replaceModLines(file.text, next);
      } catch (error) {
        throw fileProblem(error);
      }

      const valueOf = (key: AppliedKey['key']) => join(current[LIST_OF_KEY[key]]);
      const appliedKeys = plan.keys.flatMap(({ key, restore }) =>
        valueOf(key) === restore
          ? []
          : [{ file: FILE, key, previous: valueOf(key), applied: restore } as const],
      );
      const externalEdit = plan.keys.some(({ key, lastApplied }) => valueOf(key) !== lastApplied);

      if (text !== file.text) {
        try {
          await files.replaceConfigFile(FILE, { expectedSha256: file.sha256, text });
        } catch (error) {
          if (error instanceof AppError && error.code === 'FILE_CHANGED' && attempt === 0) continue;
          throw error;
        }
      }
      await repository.createUndoSet({
        undoOf: plan.sets.map((set) => set.id),
        appliedKeys,
        operationId: context.operationId,
      });
      await record({
        actor: context.requestedBy.kind === 'user' ? context.requestedBy.id : 'system',
        action: 'changes.undone',
        details: {
          operationId: context.operationId,
          keys: plan.keys.map(({ key }) => key),
          sets: plan.sets.slice(0, DETAILS_LIST_MAX).map((set) => set.id),
          changes: plan.sets.reduce((total, set) => total + set.changes.length, 0),
          ...(externalEdit ? { externalEdit: true } : {}),
        },
      });
      return;
    }
    throw new AppError('FILE_CHANGED', 'The file changed again while it was being written');
  }

  return {
    async undoPreview() {
      const pendingCount = (await repository.listPending()).length;
      const plan = supervisor.state().status === 'failed' ? await planUndo() : null;
      if (!plan) return { available: false, keys: [], changes: [], pendingCount };

      const changes = plan.sets.flatMap((set) => set.changes.map((change) => ({ set, change })));
      const authors = await authorsOf(changes.map(({ change }) => change.authorUserId));
      return {
        available: true,
        keys: plan.keys.map(({ key }) => ({ file: FILE, key })),
        changes: changes.flatMap(({ set, change }) => {
          const author = authors.get(change.authorUserId);
          return author
            ? [
                {
                  id: change.id,
                  intent: change.intent,
                  author,
                  appliedAt: set.appliedAt.toISOString(),
                },
              ]
            : [];
        }),
        pendingCount,
      };
    },

    async undo(actor, ip) {
      const { status } = supervisor.state();
      if (status !== 'failed' && status !== 'offline') {
        throw new AppError('INVALID_SERVER_STATE', `Cannot undo while the server is ${status}`, {
          details: { status },
        });
      }
      if (!(await planUndo())) throw new AppError('NOTHING_TO_UNDO', 'There is nothing to undo');

      const handle = await executor.recover(
        { author: actor, ...(ip === undefined ? {} : { ip }) },
        {
          name: 'restore',
          run: restoreLines,
        },
      );
      return { operationId: handle.operation.id };
    },

    async submit(input, actor, ip, options = {}) {
      const parsed = ModChangeIntent.safeParse(input);
      if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'The change is not valid');
      if (actor.kind !== 'user') throw new AppError('FORBIDDEN', 'Only a person asks for a change');

      // Writing only with the server off; any other state, a pending change, with no file read.
      if (supervisor.state().status !== 'off') {
        return savePending(parsed.data, actor, options.replace === true);
      }
      return writeNow(parsed.data, actor, ip, options.replace === true);
    },

    async installedModIdsSince(since) {
      const applied = await repository.listAppliedSince(since);
      return applied.flatMap((change) =>
        change.intent.type === 'mod.install' ? change.intent.modIds : [],
      );
    },

    async installsOf(workshopIds) {
      const found = new Map<string, ModInstallIntent>();
      for (const change of await repository.listInstalls(workshopIds)) {
        if (change.intent.type === 'mod.install')
          found.set(change.intent.workshopId, change.intent);
      }
      return found;
    },

    async list() {
      const pending = await repository.listPending();
      const authors = await authorsOf(pending.map((change) => change.authorUserId));
      return pending.flatMap((change) => {
        const author = authors.get(change.authorUserId);
        if (!author) return [];
        return [
          {
            id: change.id,
            intent: change.intent,
            author,
            createdAt: change.createdAt.toISOString(),
          },
        ];
      });
    },

    async sandboxOverview() {
      const [pending, applied] = await Promise.all([
        repository.listPending(),
        repository.listLastSandboxApplied(),
      ]);
      const authors = await authorsOf([...pending, ...applied].map((c) => c.authorUserId));
      const overview: SandboxOverview = { pending: new Map(), lastChange: new Map() };

      for (const change of applied) {
        const author = authors.get(change.authorUserId);
        if (change.intent.type !== 'sandbox.set' || !author) continue;
        const at = (change.resolvedAt ?? change.createdAt).toISOString();
        overview.lastChange.set(change.intent.key, { author, at });
      }
      for (const change of pending) {
        const author = authors.get(change.authorUserId);
        if (change.intent.type !== 'sandbox.set' || !author) continue;
        overview.pending.set(change.intent.key, {
          changeId: change.id,
          value: change.intent.value,
          author,
          createdAt: change.createdAt.toISOString(),
        });
      }
      return overview;
    },

    async discard(changeId, actor) {
      const change = await repository.getChange(changeId);
      if (!change) throw new AppError('NOT_FOUND', 'There is no such change');
      const notPending = new AppError('CHANGE_NOT_PENDING', 'The change is not pending any more');
      if (change.status !== 'pending') throw notPending;
      // The condition is in the update: a set that started applying meanwhile counts zero.
      if ((await repository.markDiscarded([changeId], actor.id)) === 0) throw notPending;
      await recordDiscarded(actor, [change]);
      await publishCount();
    },

    async discardAll(actor) {
      const notPending = new AppError('CHANGE_NOT_PENDING', 'The changes are being applied');
      if ((await repository.getOpenSet())?.status === 'applying') throw notPending;
      const pending = await repository.listPending();
      if (pending.length === 0) return 0;
      const count = await repository.markDiscarded(
        pending.map((change) => change.id),
        actor.id,
      );
      if (count === 0) throw notPending;
      await recordDiscarded(actor, pending);
      await publishCount();
      return count;
    },

    applyPending,

    async resume() {
      const open = await repository.getOpenSet();
      if (open?.status !== 'applying') return;

      let done = false;
      try {
        const current = readModLines((await files.readConfigFile(FILE)).text);
        done = (open.appliedKeys ?? []).every(
          (entry) => entry.file !== FILE || join(current[LIST_OF_KEY[entry.key]]) === entry.applied,
        );
      } catch (error) {
        logger.warn({ err: error }, 'could not compare the file with the interrupted application');
      }

      if (
        done &&
        open.operationId !== null &&
        (await repository.markApplied(open.id, open.operationId))
      ) {
        logger.info({ setId: open.id }, 'the interrupted application had been written: closed');
        await record({
          actor: 'system',
          action: 'changes.applied',
          details: { operationId: open.operationId, resumed: true },
        });
      } else {
        logger.info({ setId: open.id }, 'the interrupted application was not written: pending');
        await reopen(open.id);
      }
      await publishCount();
    },

    async hasPending() {
      return (await repository.listPending()).length > 0;
    },
  };
}
