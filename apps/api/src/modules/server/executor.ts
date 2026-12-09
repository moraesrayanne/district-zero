import { type Author, type OperationKind, type ServerOperation } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { type Clock } from '../../platform/clock';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import { type BackupLock } from '../backup';
import { type OperationContext, type OperationHooks, type ControllerPort } from './ports';
import { type OperationRecord, type OperationsRepository } from './operations-repository';
import { checkPrecondition, checkRecoverPrecondition, type PowerKind } from './preconditions';
import { type Supervisor } from './supervisor';

// Longest waits, so a start or a stop that never ends does not hold the only slot forever. The
// time limit of "Falhou ao ligar" (E5-08) ends the start wait long before this one.
export const START_WAIT_CEILING_MS = 40 * 60_000;
export const STOP_WAIT_CEILING_MS = 180_000;
export const WAIT_POLL_MS = 500;

export const POWER_PLANS = {
  start: ['before_start', 'controller_start', 'waiting_started'],
  stop: ['controller_stop', 'waiting_stopped', 'after_stop'],
  // stop + start by the controller, and not its restart: the pending changes are applied with the
  // game stopped, between the two.
  restart: [
    'controller_stop',
    'waiting_stopped',
    'after_stop',
    'before_start',
    'controller_start',
    'waiting_started',
  ],
} as const satisfies Record<PowerKind, readonly string[]>;

const RESUMABLE_STEP = 'waiting_started';
const POWER_ACTIONS = {
  start: 'server.start',
  stop: 'server.stop',
  restart: 'server.restart',
} as const;

export interface Requester {
  author: Author;
  // Only in memory: after a restart of the API the activity of a resumed operation has no IP.
  ip?: string;
}

export interface PlanStep {
  name: string;
  run(context: OperationContext): Promise<void>;
}

export interface OperationOutcome {
  operationId: number;
  kind: OperationKind;
  // `interrupted` only when the API itself is shutting down: the row stays `running` for the
  // reconciliation of the next start.
  status: 'succeeded' | 'failed' | 'interrupted';
  errorCode: string | null;
}

export interface OperationHandle {
  operation: ServerOperation;
  // Never rejects.
  finished: Promise<OperationOutcome>;
}

export interface ExecutorDeps {
  // The only code that may call start and stop of the controller (checked by a test).
  controller: Pick<ControllerPort, 'getState' | 'start' | 'stop'>;
  supervisor: Pick<Supervisor, 'state' | 'dispatch'>;
  backupLock: Pick<BackupLock, 'acquire' | 'release' | 'resume' | 'releaseOrphan'>;
  operations: OperationsRepository;
  hooks: OperationHooks;
  activity: Pick<ActivityService, 'record'>;
  clock: Clock;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  // Waits without touching the clock; tests pass one that yields instead of waiting.
  sleep?: (milliseconds: number) => Promise<void>;
}

export interface Executor {
  // Starts, stops or restarts the server. Answers as soon as the operation is saved and running;
  // `finished` tells how it ended. Throws SERVER_BUSY, CONTROLLER_UNAVAILABLE,
  // INVALID_SERVER_STATE, WRITES_BLOCKED or BACKUP_RUNNING without creating anything.
  run(kind: PowerKind, requester: Requester): Promise<OperationHandle>;
  // For the operations of other modules (`write`, `recover`): the same slot, the same backup lock
  // and the same row. The preconditions are the caller's.
  runExclusive(
    kind: 'write' | 'recover',
    requester: Requester,
    steps: readonly PlanStep[],
  ): Promise<OperationHandle>;
  // Undoes what a failed start left: stops the container if it still runs, runs `restore` (the
  // step of the caller, with the container stopped), applies what is pending and starts again.
  // Throws what `run` throws, and INVALID_SERVER_STATE unless the server is in "Falhou ao ligar".
  recover(requester: Requester, restore: PlanStep): Promise<OperationHandle>;
  currentOperation(): ServerOperation | null;
  // At the start of the API, before any request: resumes or closes what the last run left.
  reconcile(): Promise<void>;
  // The API is shutting down: the waits end and the operation stays as it is, for the next start.
  stop(): void;
}

interface Live {
  id: number;
  kind: OperationKind;
  requestedBy: Author;
  ip: string | undefined;
  startedAt: Date;
  step: string;
  lockToken: string;
}

// A step failed on purpose: the code goes to the row.
class OperationFailure extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

class ExecutorStopped extends Error {}

const realSleep = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

function isPower(kind: OperationKind): kind is PowerKind {
  return kind === 'start' || kind === 'stop' || kind === 'restart';
}

function failureCode(error: unknown): string | undefined {
  if (error instanceof OperationFailure) return error.code;
  if (error instanceof AppError) return error.code;
  return undefined;
}

export function createExecutor(deps: ExecutorDeps): Executor {
  const { controller, supervisor, backupLock, operations, hooks, activity, clock, logger } = deps;
  const sleep = deps.sleep ?? realSleep;

  // The single slot: `taken` from the first instant of a request, `current` once it is saved.
  let taken = false;
  let current: Live | null = null;
  let stopped = false;

  const nowMs = () => clock.now().getTime();

  function toOperation(live: Live): ServerOperation {
    return {
      id: live.id,
      kind: live.kind,
      step: live.step,
      requestedBy: live.requestedBy,
      startedAt: live.startedAt.toISOString(),
    };
  }

  function busy(): AppError {
    return new AppError('SERVER_BUSY', 'Another operation is running', {
      details: { operation: current === null ? null : toOperation(current) },
    });
  }

  async function waitFor(
    check: () => 'done' | 'failed' | null,
    ceilingMs: number,
    ceilingCode: string,
    failedCode: string,
  ): Promise<void> {
    const deadline = nowMs() + ceilingMs;
    for (;;) {
      if (stopped) throw new ExecutorStopped();
      const result = check();
      if (result === 'done') return;
      if (result === 'failed') throw new OperationFailure(failedCode);
      if (nowMs() >= deadline) throw new OperationFailure(ceilingCode);
      await sleep(WAIT_POLL_MS);
    }
  }

  // The controller did not answer in time: it is not repeated, and what the supervisor sees in
  // the next step decides.
  async function callController(call: () => Promise<unknown>, what: string) {
    try {
      await call();
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'CONTROLLER_UNAVAILABLE') throw error;
      logger.warn({ what }, 'the controller did not answer; waiting for what the supervisor sees');
    }
  }

  async function runHook(hook: () => Promise<void>) {
    try {
      await hook();
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error({ err: error }, 'an operation hook failed');
      throw new OperationFailure('HOOK_FAILED');
    }
  }

  const POWER_STEPS: Record<string, PlanStep> = {
    before_start: {
      name: 'before_start',
      run: (context) => runHook(() => hooks.beforeStart(context)),
    },
    after_stop: { name: 'after_stop', run: (context) => runHook(() => hooks.afterStop(context)) },
    controller_start: {
      name: 'controller_start',
      run: () => callController(() => controller.start(), 'start'),
    },
    controller_stop: {
      name: 'controller_stop',
      run: () => callController(() => controller.stop(), 'stop'),
    },
    waiting_started: {
      name: 'waiting_started',
      run: () => {
        const status = () => supervisor.state().status;
        return waitFor(
          () => (status() === 'on' ? 'done' : status() === 'failed' ? 'failed' : null),
          START_WAIT_CEILING_MS,
          'START_WAIT_EXCEEDED',
          'START_FAILED',
        );
      },
    },
    waiting_stopped: {
      name: 'waiting_stopped',
      run: () =>
        waitFor(
          () => (supervisor.state().status === 'off' ? 'done' : null),
          STOP_WAIT_CEILING_MS,
          'STOP_WAIT_EXCEEDED',
          'STOP_FAILED',
        ),
    },
  };

  async function containerRunning(): Promise<boolean> {
    try {
      return (await controller.getState()).running;
    } catch {
      throw new AppError('CONTROLLER_UNAVAILABLE', 'The controller did not answer');
    }
  }

  // The name is the one the supervisor knows, to show "Desligando" only if there is something to
  // stop. The container decides, and not the stored state: a start that hangs keeps it running.
  const STOP_IF_RUNNING: PlanStep = {
    name: 'controller_stop',
    run: async () => {
      if (!(await containerRunning())) return;
      await callController(() => controller.stop(), 'stop');
      const deadline = nowMs() + STOP_WAIT_CEILING_MS;
      while (await containerRunning()) {
        if (stopped) throw new ExecutorStopped();
        if (nowMs() >= deadline) throw new OperationFailure('STOP_WAIT_EXCEEDED');
        await sleep(WAIT_POLL_MS);
      }
    },
  };

  function powerPlan(kind: PowerKind): PlanStep[] {
    return POWER_PLANS[kind].map((name) => {
      const step = POWER_STEPS[name];
      if (!step) throw new Error(`no step named ${name}`);
      return step;
    });
  }

  async function recordResult(live: Live, outcome: OperationOutcome, bySystem: boolean) {
    if (!isPower(live.kind)) return;
    const actor = live.requestedBy.kind === 'user' && !bySystem ? live.requestedBy.id : 'system';
    const details = {
      operationId: live.id,
      result: outcome.status,
      ...(outcome.errorCode === null ? {} : { errorCode: outcome.errorCode }),
    };
    try {
      await activity.record({
        actor,
        action: POWER_ACTIONS[live.kind],
        details,
        ...(actor !== 'system' && live.ip !== undefined ? { ip: live.ip } : {}),
      });
    } catch (error) {
      logger.error({ err: error }, 'could not record the activity of the operation');
    }
  }

  async function finish(live: Live, errorCode: string | null, bySystem = false) {
    const status = errorCode === null ? 'succeeded' : 'failed';
    const outcome: OperationOutcome = { operationId: live.id, kind: live.kind, status, errorCode };
    try {
      await operations.finish(live.id, { status, errorCode }, clock.now());
    } catch (error) {
      logger.error({ err: error }, 'could not save the result of the operation');
    }
    await backupLock.release(live.lockToken).catch((error: unknown) => {
      logger.warn({ err: error }, 'could not release the backup lock');
    });
    supervisor.dispatch({ type: 'operation.finished', ok: errorCode === null });
    current = null;
    taken = false;
    await recordResult(live, outcome, bySystem);
    return outcome;
  }

  async function drive(
    live: Live,
    plan: readonly PlanStep[],
    from: number,
  ): Promise<OperationOutcome> {
    const context: OperationContext = {
      operationId: live.id,
      kind: live.kind,
      requestedBy: live.requestedBy,
    };
    let errorCode: string | null = null;
    try {
      for (let index = from; index < plan.length; index += 1) {
        const step = plan[index];
        if (!step) break;
        if (index > from) {
          await operations.setStep(live.id, step.name, clock.now());
          live.step = step.name;
          supervisor.dispatch({ type: 'operation.step', step: step.name });
        }
        await step.run(context);
      }
    } catch (error) {
      if (error instanceof ExecutorStopped) {
        return { operationId: live.id, kind: live.kind, status: 'interrupted', errorCode: null };
      }
      errorCode = failureCode(error) ?? 'INTERNAL_ERROR';
      if (failureCode(error) === undefined) logger.error({ err: error }, 'an operation failed');
    }
    return finish(live, errorCode);
  }

  async function begin(
    kind: OperationKind,
    requester: Requester,
    plan: readonly PlanStep[],
    precheck: () => Promise<void>,
  ): Promise<OperationHandle> {
    if (taken) throw busy();
    taken = true;

    let token: string | null = null;
    let live: Live;
    try {
      await precheck();
      token = await backupLock.acquire(kind);
      const first = plan[0];
      if (!first) throw new Error('an operation needs at least one step');
      const now = clock.now();
      const id = await operations.create({
        kind,
        requestedBy: requester.author,
        step: first.name,
        lockToken: token,
        now,
      });
      live = {
        id,
        kind,
        requestedBy: requester.author,
        ip: requester.ip,
        startedAt: now,
        step: first.name,
        lockToken: token,
      };
    } catch (error) {
      if (token !== null) await backupLock.release(token).catch(() => false);
      taken = false;
      throw error;
    }

    current = live;
    supervisor.dispatch({
      type: 'operation.started',
      id: live.id,
      kind,
      step: live.step,
      requestedBy: live.requestedBy,
    });
    return { operation: toOperation(live), finished: drive(live, plan, 0) };
  }

  async function checkState(kind: PowerKind) {
    let running: boolean;
    try {
      running = (await controller.getState()).running;
    } catch {
      throw new AppError('CONTROLLER_UNAVAILABLE', 'The controller did not answer');
    }
    const { status } = supervisor.state();
    const result = checkPrecondition(kind, status, running);
    if (result.ok) return;
    throw new AppError(result.code, `Cannot ${kind} while the server is ${status}`, {
      details: { status },
    });
  }

  async function interrupt(record: OperationRecord) {
    const live: Live = {
      id: record.id,
      kind: record.kind,
      requestedBy: record.requestedBy,
      ip: undefined,
      startedAt: record.createdAt,
      step: record.step,
      lockToken: record.lockToken ?? '',
    };
    logger.warn({ operationId: record.id, step: record.step }, 'closing an interrupted operation');
    const outcome: OperationOutcome = {
      operationId: live.id,
      kind: live.kind,
      status: 'failed',
      errorCode: 'INTERRUPTED',
    };
    await operations.finish(live.id, { status: 'failed', errorCode: 'INTERRUPTED' }, clock.now());
    if (record.lockToken !== null) {
      await backupLock.release(record.lockToken).catch((error: unknown) => {
        logger.warn({ err: error }, 'could not release the backup lock');
      });
    }
    await recordResult(live, outcome, true);
  }

  async function resume(record: OperationRecord, kind: PowerKind) {
    const live: Live = {
      id: record.id,
      kind,
      requestedBy: record.requestedBy,
      ip: undefined,
      startedAt: record.createdAt,
      step: record.step,
      lockToken: record.lockToken ?? '',
    };
    if (record.lockToken !== null) await backupLock.resume(record.lockToken);
    taken = true;
    current = live;
    const plan = powerPlan(kind);
    const from = plan.findIndex((step) => step.name === RESUMABLE_STEP);
    logger.info({ operationId: record.id }, 'resuming an operation that was waiting for the start');
    void drive(live, plan, from);
  }

  async function settle(record: OperationRecord, keep: string[]) {
    if (isPower(record.kind) && record.step === RESUMABLE_STEP && !taken) {
      await resume(record, record.kind);
      if (record.lockToken !== null) keep.push(record.lockToken);
      return;
    }
    await interrupt(record);
  }

  return {
    run(kind, requester) {
      return begin(kind, requester, powerPlan(kind), () => checkState(kind));
    },

    recover(requester, restore) {
      const step = (name: string) => {
        const found = POWER_STEPS[name];
        if (!found) throw new Error(`no step named ${name}`);
        return found;
      };
      const plan = [
        STOP_IF_RUNNING,
        restore,
        step('before_start'),
        step('controller_start'),
        step('waiting_started'),
      ];
      return begin('recover', requester, plan, async () => {
        await containerRunning();
        const { status } = supervisor.state();
        const result = checkRecoverPrecondition(status);
        if (result.ok) return;
        throw new AppError(result.code, `Cannot undo while the server is ${status}`, {
          details: { status },
        });
      });
    },

    runExclusive(kind, requester, steps) {
      return begin(kind, requester, steps, () => Promise.resolve());
    },

    currentOperation: () => (current === null ? null : toOperation(current)),

    async reconcile() {
      const rows = await operations.running();
      const keep: string[] = [];
      for (const record of rows) {
        try {
          await settle(record, keep);
        } catch (error) {
          logger.error({ err: error, operationId: record.id }, 'could not settle an operation');
        }
      }
      await backupLock.releaseOrphan(keep).catch((error: unknown) => {
        logger.warn({ err: error }, 'could not check the backup lock for an orphan');
      });
    },

    stop() {
      stopped = true;
    },
  };
}
