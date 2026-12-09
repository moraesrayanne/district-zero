import {
  ChangeIntent,
  type AppliedKey,
  type Author,
  type ChangeWarning,
  type SubmitResult,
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
import { type ChangeRecord, type ChangesRepository } from './repository';
import { type ServerFiles } from './ports';

const FILE = 'serverIni';
// What goes into the Atividade is a summary: the list of a big set does not fit its 4 KB.
const DETAILS_LIST_MAX = 25;

const LIST_KEYS = [
  ['mods', 'Mods'],
  ['workshopItems', 'WorkshopItems'],
  ['map', 'Map'],
] as const;

export interface ApplyOptions {
  // A copy of the file even when nothing is written (the restart cycle, architecture 4.4).
  snapshot?: boolean;
}

export interface ChangesService {
  // Writes now with the server off, or keeps the change as pending in any other state. A write
  // that fails saves nothing: the change is discarded and the error is the one of the operation.
  submit(intent: ChangeIntent, actor: Author, ip?: string): Promise<SubmitResult>;
  // Applies the pending changes on the file as it is now. Only from inside an operation of the
  // executor (it has the slot and the backup lock), with the container stopped: it checks that
  // again with the controller and writes nothing otherwise.
  applyPending(
    context: OperationContext,
    options?: ApplyOptions,
  ): Promise<{ warnings: ChangeWarning[] }>;
  // At the start of the API: a set left `applying` becomes applied if the file already has what
  // was going to be written, and goes back to pending if not.
  resume(): Promise<void>;
  // For the alerts (E9-03).
  hasPending(): Promise<boolean>;
}

export interface ChangesServiceDeps {
  repository: ChangesRepository;
  files: ServerFiles;
  controller: Pick<ControllerPort, 'getState'>;
  supervisor: Pick<Supervisor, 'state'>;
  executor: Pick<Executor, 'runExclusive'>;
  activity: Pick<ActivityService, 'record'>;
  events: Pick<EventBus, 'publish'>;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

function toModIntent(intent: ChangeIntent): ModIntent {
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

interface Plan {
  keys: AppliedKey[];
  text: string;
  warnings: ChangeWarning[];
}

// Pure: the same file and the same changes give the same plan.
function plan(text: string, pending: readonly ChangeRecord[]): Plan {
  try {
    const current = readModLines(text);
    const { lines, warnings } = applyIntents(
      current,
      pending.map((change) => toModIntent(change.intent)),
    );
    return { keys: changedKeys(current, lines), text: replaceModLines(text, lines), warnings };
  } catch (error) {
    throw fileProblem(error);
  }
}

export function createChangesService({
  repository,
  files,
  controller,
  supervisor,
  executor,
  activity,
  events,
  logger,
}: ChangesServiceDeps): ChangesService {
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

  type Attempt = { done: Plan & { wrote: boolean } } | { fileChanged: true };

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

    try {
      await files.replaceConfigFile(FILE, { expectedSha256: file.sha256, text: result.text });
    } catch (error) {
      await reopen(setId);
      if (error instanceof AppError && error.code === 'FILE_CHANGED') return { fileChanged: true };
      throw error;
    }
    return { done: { ...result, wrote: true } };
  }

  async function applyPending(
    context: OperationContext,
    options: ApplyOptions = {},
  ): Promise<{ warnings: ChangeWarning[] }> {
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
    const { wrote, keys, warnings } = attempt.done;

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
          .map((change) => ({ workshopId: change.intent.workshopId, type: change.intent.type })),
        authors: [...new Set(pending.map((change) => change.authorUserId))].slice(
          0,
          DETAILS_LIST_MAX,
        ),
      },
    });
    await publishCount();
    return { warnings };
  }

  async function savePending(intent: ChangeIntent, actor: Extract<Author, { kind: 'user' }>) {
    const { changeId } = await repository.addChange(intent, actor.id);
    await record({
      actor: actor.id,
      action: 'changes.created',
      details: { changeId, type: intent.type, workshopId: intent.workshopId, title: intent.title },
    });
    await publishCount();
    return changeId;
  }

  async function writeNow(
    intent: ChangeIntent,
    actor: Extract<Author, { kind: 'user' }>,
    ip: string | undefined,
  ): Promise<SubmitResult> {
    const state: { changeId?: number; failure?: unknown; warnings: ChangeWarning[] } = {
      warnings: [],
    };
    const handle = await executor.runExclusive(
      'write',
      { author: actor, ...(ip === undefined ? {} : { ip }) },
      [
        {
          name: 'write',
          run: async (context) => {
            try {
              state.changeId = (await repository.addChange(intent, actor.id)).changeId;
              state.warnings = (await applyPending(context)).warnings;
            } catch (error) {
              state.failure = error;
              throw error;
            }
          },
        },
      ],
    );
    const outcome = await handle.finished;

    if (outcome.status === 'succeeded' && state.changeId !== undefined) {
      return { result: 'applied', changeId: state.changeId, warnings: state.warnings };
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

  return {
    async submit(input, actor, ip) {
      const parsed = ChangeIntent.safeParse(input);
      if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'The change is not valid');
      if (actor.kind !== 'user') throw new AppError('FORBIDDEN', 'Only a person asks for a change');

      // Writing only with the server off; any other state, a pending change, with no file read.
      if (supervisor.state().status !== 'off') {
        const changeId = await savePending(parsed.data, actor);
        return { result: 'pending', changeId, warnings: [] };
      }
      return writeNow(parsed.data, actor, ip);
    },

    applyPending,

    async resume() {
      const open = await repository.getOpenSet();
      if (open?.status !== 'applying') return;

      let done = false;
      try {
        const current = readModLines((await files.readConfigFile(FILE)).text);
        done = (open.appliedKeys ?? []).every(
          ({ key, applied }) => join(current[LIST_OF_KEY[key]]) === applied,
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
