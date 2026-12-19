import {
  ChangeIntent,
  ModChangeIntent,
  WORLD_CHANGES_MAX,
  targetOf,
  titleOf,
  type Author,
  type ChangeTarget,
  type ChangeWarning,
  type ModInstallIntent,
  type PendingChange,
  type AppliedKey as StoredKey,
  type PendingSetting,
  type SandboxSetIntent,
  type ServerIniAppliedKey,
  type SubmitResult,
  type UndoPreviewResponse,
} from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { IniError, readModLines, replaceModLines, type ModLines } from '../../core/ini';
import {
  LuaError,
  readSandboxVars,
  replaceSandboxValues,
  restoreSandboxLiterals,
  type LuaEntry,
} from '../../core/lua';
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
import {
  type ConfigFileContent,
  type ConfigFileName,
  type SandboxValidator,
  type ServerCycle,
  type ServerFiles,
  type UserNames,
} from './ports';

const FILE = 'serverIni';
const SANDBOX_FILE = 'sandboxVars';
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

export interface SubmitManyOptions {
  // The targets whose pending change of another person the request takes the place of, instead of
  // being refused with CHANGE_CONFLICT.
  replace?: readonly ChangeTarget[];
}

// `discarded`: the request only took back pending changes of the same person (a removal of what an
// install of theirs still waited to put there); `changeIds` are the discarded ones.
export interface SubmitManyResult {
  result: SubmitResult['result'];
  changeIds: number[];
  warnings: ChangeWarning[];
  copyCreatedAt?: string;
}

export interface ChangesService {
  // Several changes in one request, all or none: written now in one operation of the executor with
  // the server off, or kept as pending in any other state. A conflict on any target refuses the
  // whole request: CHANGE_CONFLICT with all of them, and nothing is created or written.
  submitMany(
    intents: readonly ChangeIntent[],
    actor: Author,
    ip?: string,
    options?: SubmitManyOptions,
  ): Promise<SubmitManyResult>;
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
  // The world module's check of the values, run again against the file of the moment of writing.
  validateSandbox: SandboxValidator;
}

type AppliedKey = ServerIniAppliedKey;

function modIntentsOf(changes: readonly ChangeRecord[]): ModChangeIntent[] {
  return changes.flatMap(({ intent }) => (intent.type === 'sandbox.set' ? [] : [intent]));
}

const modChangesOf = (changes: readonly ChangeRecord[]) =>
  changes.filter(({ intent }) => intent.type !== 'sandbox.set');

// The `sandbox.set` of the group, the newest one of each key (the oldest first in the list).
function sandboxIntentsOf(changes: readonly ChangeRecord[]): SandboxSetIntent[] {
  const newest = new Map<string, SandboxSetIntent>();
  for (const { intent } of changes) {
    if (intent.type === 'sandbox.set') newest.set(intent.key, intent);
  }
  return [...newest.values()];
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
  if (error instanceof LuaError) {
    const refused = ['LUA_INVALID_VALUE', 'LUA_TYPE_MISMATCH', 'LUA_KEY_MISSING'];
    if (refused.includes(error.code)) {
      return new AppError(
        'PENDING_CHANGES_INVALID',
        'A pending change has a value the file refuses',
        {
          details: {
            reason: error.code,
            keys: error.details.key === undefined ? [] : [error.details.key],
          },
        },
      );
    }
    return new AppError('SANDBOX_VARS_INVALID', 'The world options file cannot be changed safely', {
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

// The name of each option of the world that the sets changed, as the person saw it.
function optionNames(sets: readonly AppliedSet[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const { intent } of sets.flatMap((set) => set.changes)) {
    if (intent.type === 'sandbox.set') names.set(intent.key, intent.name);
  }
  return names;
}

interface UndoKey {
  file: ConfigFileName;
  key: string;
  // The value of before the cycle (the oldest `previous`) and the last one written.
  restore: string;
  lastApplied: string;
}

interface UndoPlan {
  sets: AppliedSet[];
  keys: UndoKey[];
}

const KEY_NAMES: AppliedKey['key'][] = ['Mods', 'WorkshopItems', 'Map'];

// Pure. Per file and key: the oldest `previous` and the last `applied` of the sets of the cycle. An
// undo set in the cycle means that one was done already: it is not undone.
function undoPlanOf(sets: readonly AppliedSet[]): UndoPlan | null {
  if (sets.some((set) => set.kind === 'undo')) return null;
  const touching = sets.filter((set) => set.appliedKeys.length > 0);
  const grouped = new Map<string, UndoKey>();
  for (const key of touching.flatMap((set) => set.appliedKeys)) {
    const id = `${key.file}:${key.key}`;
    const restore = grouped.get(id)?.restore ?? key.previous;
    grouped.set(id, { file: key.file, key: key.key, restore, lastApplied: key.applied });
  }
  const keys = [
    ...KEY_NAMES.flatMap((name) => grouped.get(`${FILE}:${name}`) ?? []),
    ...[...grouped.values()].filter((key) => key.file === SANDBOX_FILE),
  ];
  return keys.length === 0 ? null : { sets: [...touching], keys };
}

type Placed =
  | { kind: 'cancelled'; changeIds: number[] }
  | { kind: 'added'; changeIds: number[]; intents: ChangeIntent[]; warnings: ChangeWarning[] };

// What one file gets from the pending changes. Pure: the same file and the same changes give the
// same plan.
interface FilePlan {
  name: ConfigFileName;
  read: ConfigFileContent;
  // The file after the changes; the same as `read.text` when nothing changes.
  text: string;
  keys: StoredKey[];
  warnings: ChangeWarning[];
  // The keys whose value in the file was not the one the person saw (edited outside the panel).
  outsideEdits: string[];
  // Whether the file already has the value that a saved key says was written.
  holds(key: StoredKey): boolean;
}

function planIni(read: ConfigFileContent, pending: readonly ChangeRecord[]): FilePlan {
  try {
    const current = readModLines(read.text);
    const { lines, warnings } = applyIntents(current, modIntentsOf(pending).map(toModIntent));
    return {
      name: FILE,
      read,
      text: replaceModLines(read.text, lines),
      keys: changedKeys(current, lines),
      warnings,
      outsideEdits: [],
      holds: (key) => key.file === FILE && join(current[LIST_OF_KEY[key.key]]) === key.applied,
    };
  } catch (error) {
    throw fileProblem(error);
  }
}

const NUMBER_LITERAL = /^-?\d+(?:\.\d+)?$/;

// `1` and `1.0` are the same value; the game writes the file again in its own way.
function sameLiteral(found: string | undefined, expected: string): boolean {
  if (found === undefined) return false;
  if (found === expected) return true;
  return (
    NUMBER_LITERAL.test(found) &&
    NUMBER_LITERAL.test(expected) &&
    Number(found) === Number(expected)
  );
}

function planSandbox(
  read: ConfigFileContent,
  wanted: readonly SandboxSetIntent[],
  validate: SandboxValidator,
): FilePlan {
  let entries: LuaEntry[];
  try {
    entries = readSandboxVars(read.text);
  } catch (error) {
    throw fileProblem(error);
  }

  const requested = wanted.map(({ key, value }) => ({ key, value }));
  const problems = validate(requested, entries);
  if (problems.length > 0) {
    throw new AppError(
      'PENDING_CHANGES_INVALID',
      'A pending change does not fit the file as it is',
      {
        details: { problems },
      },
    );
  }

  let replaced: ReturnType<typeof replaceSandboxValues>;
  try {
    replaced = replaceSandboxValues(
      read.text,
      requested.map(({ key, value }) => ({ path: key, value })),
    );
  } catch (error) {
    throw fileProblem(error);
  }

  const byKey = new Map(entries.map((entry) => [entry.path, entry]));
  return {
    name: SANDBOX_FILE,
    read,
    text: replaced.text,
    keys: replaced.applied.flatMap(({ path, previous, applied }) =>
      previous === applied ? [] : [{ file: SANDBOX_FILE, key: path, previous, applied } as const],
    ),
    warnings: [],
    // A value that is already the new one was applied by an attempt that was interrupted.
    outsideEdits: wanted.flatMap(({ key, value, expectedPrevious }) => {
      const found = byKey.get(key)?.value;
      return found !== expectedPrevious && found !== value ? [key] : [];
    }),
    holds: (key) =>
      key.file === SANDBOX_FILE && sameLiteral(byKey.get(key.key)?.literal, key.applied),
  };
}

// The keys that were written already keep their oldest `previous`, so an undo still gives back the
// value of before the first attempt; the new plan only moves `applied`.
function mergeKeys(written: readonly StoredKey[], planned: readonly StoredKey[]): StoredKey[] {
  const merged = new Map<string, StoredKey>(written.map((key) => [`${key.file}:${key.key}`, key]));
  for (const key of planned) {
    const id = `${key.file}:${key.key}`;
    merged.set(id, { ...key, previous: merged.get(id)?.previous ?? key.previous });
  }
  return [...merged.values()];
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
  validateSandbox,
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

  // One change of a mod: who has it and which one it is. Several of the options of the world: all of
  // them, each with the value the other person left, so the screen can ask about every one.
  async function conflictOf(conflicts: readonly ChangeRecord[]): Promise<AppError> {
    const authors = await authorsOf(conflicts.map((change) => change.authorUserId));
    const message = 'Another person already has a pending change here';
    const settings = conflicts.flatMap((change) =>
      change.intent.type === 'sandbox.set' ? [{ change, intent: change.intent }] : [],
    );
    const [first] = conflicts;
    if (settings.length === 0 && first) {
      return new AppError('CHANGE_CONFLICT', message, {
        details: { changeId: first.id, author: authors.get(first.authorUserId) },
      });
    }
    return new AppError('CHANGE_CONFLICT', message, {
      details: {
        conflicts: settings.map(({ change, intent }) => ({
          key: intent.key,
          author: authors.get(change.authorUserId),
          changeId: change.id,
          value: intent.value,
        })),
      },
    });
  }

  async function assertNoConflict(decisions: readonly Decision[]) {
    const conflicts = decisions.flatMap((decision) =>
      decision.kind === 'conflict' ? [decision.with] : [],
    );
    if (conflicts.length > 0) throw await conflictOf(conflicts);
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

  interface Applied {
    keys: StoredKey[];
    warnings: ChangeWarning[];
    wrote: boolean;
    // The district.ini was written: that write already made the copy of the cycle.
    wroteIni: boolean;
    copyCreatedAt?: Date;
    outsideEdits: string[];
  }
  type Attempt = { done: Applied } | { fileChanged: true };

  // The files the pending changes are about, planned from what they have now.
  async function planFiles(pending: readonly ChangeRecord[]): Promise<FilePlan[]> {
    const plans: FilePlan[] = [];
    if (modIntentsOf(pending).length > 0) {
      plans.push(planIni(await files.readConfigFile(FILE), pending));
    }
    const wanted = sandboxIntentsOf(pending);
    if (wanted.length > 0) {
      plans.push(planSandbox(await files.readConfigFile(SANDBOX_FILE), wanted, validateSandbox));
    }
    return plans;
  }

  // Every plan is made before any file is written, so a change that does not fit one file stops
  // the whole group with nothing written. The files go one at a time, the district.ini first: if
  // the second one fails the first stays written and the group stays `applying` with its keys, so
  // the next attempt (or the resume) finishes it and an undo still has the value of before.
  async function attemptApply(
    context: OperationContext,
    pending: readonly ChangeRecord[],
  ): Promise<Attempt> {
    const plans = await planFiles(pending);
    // All the pending changes are in the one open set.
    const setId = (pending[0] as ChangeRecord).changeSetId;
    const open = await repository.getOpenSet();

    // What an earlier attempt wrote is still in the files: those keys keep their `previous`.
    const written = (open?.appliedKeys ?? []).filter((key) =>
      plans.some((plan) => plan.name === key.file && plan.holds(key)),
    );
    const keys = mergeKeys(
      written,
      plans.flatMap((plan) => plan.keys),
    );

    // Marked before the write: a restart of the API in between finds the set `applying`, with the
    // keys, and compares them with the files.
    const saved =
      open?.status === 'applying'
        ? await repository.updateApplying(setId, keys, context.operationId)
        : await repository.markApplying(setId, keys, context.operationId);
    if (!saved) {
      throw new AppError('CONFLICT', 'The pending changes were taken by another application');
    }

    const warnings = plans.flatMap((plan) => plan.warnings);
    const outsideEdits = plans.flatMap((plan) => plan.outsideEdits);
    const toWrite = plans.filter((plan) => plan.text !== plan.read.text);
    if (toWrite.length === 0)
      return { done: { keys, warnings, outsideEdits, wrote: false, wroteIni: false } };

    let copyCreatedAt: Date | undefined;
    for (const plan of toWrite) {
      try {
        const copy = await files.replaceConfigFile(plan.name, {
          expectedSha256: plan.read.sha256,
          text: plan.text,
        });
        copyCreatedAt ??= copy.createdAt;
      } catch (error) {
        // Back to pending only when nothing was written, in this attempt or in an earlier one.
        if (copyCreatedAt === undefined && written.length === 0) await reopen(setId);
        if (error instanceof AppError && error.code === 'FILE_CHANGED')
          return { fileChanged: true };
        throw error;
      }
    }
    return {
      done: {
        keys,
        warnings,
        outsideEdits,
        wrote: true,
        wroteIni: toWrite.some((plan) => plan.name === FILE),
        ...(copyCreatedAt ? { copyCreatedAt } : {}),
      },
    };
  }

  // What the Atividade keeps of the options of the world: few items and short texts, to stay under
  // its 4 KB. The names and the values are the ones the person saw, kept in the intent.
  function settingsOf(intents: readonly SandboxSetIntent[]) {
    return intents.slice(0, DISCARD_LIST_MAX).map((intent) => ({
      key: intent.key.slice(0, DISCARD_TITLE_MAX * 2),
      name: intent.name.slice(0, DISCARD_TITLE_MAX),
      before: intent.previousText.slice(0, DISCARD_TITLE_MAX),
      after: intent.valueText.slice(0, DISCARD_TITLE_MAX),
    }));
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

    // The game or a person may have changed a file between the read and the write: once more
    // from the new content, as the pending changes are intents and not text.
    let attempt = await attemptApply(context, pending);
    if ('fileChanged' in attempt) attempt = await attemptApply(context, pending);
    if ('fileChanged' in attempt) {
      throw new AppError('FILE_CHANGED', 'The file changed again while it was being written');
    }
    const { wrote, wroteIni, keys, warnings, copyCreatedAt, outsideEdits } = attempt.done;

    const setId = (pending[0] as ChangeRecord).changeSetId;
    if (!(await repository.markApplied(setId, context.operationId))) {
      throw new Error('the change set was not applying when it was closed');
    }
    // A write of the district.ini already made a copy of the old content; one of the other file
    // did not make the copy of the cycle.
    if (snapshot && !wroteIni) await files.snapshot(FILE, 'restart');

    logger.info({ operationId: context.operationId, changes: pending.length, wrote }, 'applied');
    const actor = context.requestedBy.kind === 'user' ? context.requestedBy.id : 'system';
    const settings = settingsOf(sandboxIntentsOf(pending));
    await record({
      actor,
      action: 'changes.applied',
      details: {
        operationId: context.operationId,
        changes: pending.length,
        keys: keys.filter((key) => key.file === FILE).map((key) => key.key),
        mods: modChangesOf(pending)
          .slice(0, DETAILS_LIST_MAX)
          .map((change) => ({ ...aboutOf(change.intent), type: change.intent.type })),
        ...(settings.length === 0 ? {} : { settings }),
        authors: [...new Set(pending.map((change) => change.authorUserId))].slice(
          0,
          DETAILS_LIST_MAX,
        ),
      },
    });
    if (outsideEdits.length > 0) {
      await record({
        actor,
        action: 'changes.outside_edit',
        details: {
          operationId: context.operationId,
          keys: outsideEdits.slice(0, DETAILS_LIST_MAX),
        },
      });
    }
    await publishCount();
    return { warnings, ...(copyCreatedAt ? { copyCreatedAt } : {}) };
  }

  // The intents of a request with the person's decision on each: `replace` has the targets whose
  // pending change of someone else is taken over.
  function decideAll(
    intents: readonly ChangeIntent[],
    actor: UserAuthor,
    replace: ReadonlySet<ChangeTarget>,
    pending: readonly ChangeRecord[],
  ): Decision[] {
    return intents.map((intent) =>
      decide(intent, actor.id, replace.has(targetOf(intent)), pending),
    );
  }

  function placeAll(
    intents: readonly ChangeIntent[],
    actor: UserAuthor,
    replace: ReadonlySet<ChangeTarget>,
  ): Promise<Placed> {
    return exclusive(async () => {
      const pending = await repository.listPending();
      const decisions = decideAll(intents, actor, replace, pending);
      await assertNoConflict(decisions);

      const cancelled = decisions.flatMap((decision) =>
        decision.kind === 'cancel' ? decision.changes : [],
      );
      if (cancelled.length > 0) {
        const ids = cancelled.map((change) => change.id);
        if ((await repository.markDiscarded(ids, actor.id)) === 0) {
          throw new AppError('CONFLICT', 'The pending changes are being applied');
        }
        await recordDiscarded(actor, cancelled);
      }

      const adding = intents.flatMap((intent, index) => {
        const decision = decisions[index];
        return decision?.kind === 'add' ? [{ intent, replaces: decision.replaces }] : [];
      });
      if (adding.length === 0) {
        await publishCount();
        return { kind: 'cancelled', changeIds: cancelled.map((change) => change.id) };
      }

      const { added } = await repository.addChanges(
        adding.map(({ intent, replaces }) => ({
          intent,
          replaces: replaces.map((change) => change.id),
        })),
        actor.id,
      );
      const replacedIds = new Set(added.flatMap((entry) => entry.replaced));
      for (const [index, entry] of adding.entries()) {
        const changeId = added[index]?.changeId;
        if (changeId === undefined) continue;
        for (const old of entry.replaces) {
          // Taking the place of one's own pending change is not worth a line in the Atividade.
          if (!added[index]?.replaced.includes(old.id) || old.authorUserId === actor.id) continue;
          await record({
            actor: actor.id,
            action: 'changes.replaced',
            details: {
              replaced: summaryOf(old),
              replacedBy: {
                id: changeId,
                ...aboutOf(entry.intent),
                type: entry.intent.type,
                title: titleOf(entry.intent).slice(0, DISCARD_TITLE_MAX),
                authorId: actor.id,
              },
            },
          });
        }
      }

      const otherIds = pending
        .filter((change) => change.authorUserId !== actor.id && !replacedIds.has(change.id))
        .map((change) => change.authorUserId);
      const authors = [...(await authorsOf(otherIds)).values()];
      const [first, ...rest] = authors;
      const warnings: ChangeWarning[] = first
        ? [{ code: 'OTHER_USER_PENDING', authors: [first, ...rest] }]
        : [];
      return {
        kind: 'added',
        changeIds: added.map((entry) => entry.changeId),
        intents: adding.map(({ intent }) => intent),
        warnings,
      };
    });
  }

  // One line for the request, not one for each option: "Ray changed 3 options".
  async function recordCreated(actor: UserAuthor, intents: readonly ChangeIntent[], ids: number[]) {
    const settings = intents.flatMap((intent) => (intent.type === 'sandbox.set' ? [intent] : []));
    if (settings.length > 0) {
      await record({
        actor: actor.id,
        action: 'changes.created',
        details: { type: 'sandbox.set', count: settings.length, settings: settingsOf(settings) },
      });
    }
    for (const [index, intent] of intents.entries()) {
      const changeId = ids[index];
      if (intent.type === 'sandbox.set' || changeId === undefined) continue;
      await record({
        actor: actor.id,
        action: 'changes.created',
        details: {
          changeId,
          type: intent.type,
          ...aboutOf(intent),
          title: titleOf(intent),
        },
      });
    }
  }

  async function savePending(
    intents: readonly ChangeIntent[],
    actor: UserAuthor,
    replace: ReadonlySet<ChangeTarget>,
  ): Promise<SubmitManyResult> {
    const placed = await placeAll(intents, actor, replace);
    if (placed.kind === 'cancelled') {
      return { result: 'discarded', changeIds: placed.changeIds, warnings: [] };
    }
    await recordCreated(actor, placed.intents, placed.changeIds);
    await publishCount();
    return { result: 'pending', changeIds: placed.changeIds, warnings: placed.warnings };
  }

  async function writeNow(
    intents: readonly ChangeIntent[],
    actor: UserAuthor,
    ip: string | undefined,
    replace: ReadonlySet<ChangeTarget>,
  ): Promise<SubmitManyResult> {
    // Refused before the slot is taken, so a conflict does not leave a failed operation behind.
    await assertNoConflict(decideAll(intents, actor, replace, await repository.listPending()));

    const state: {
      changeIds?: number[];
      cancelledIds?: number[];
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
              const placed = await placeAll(intents, actor, replace);
              if (placed.kind === 'cancelled') {
                state.cancelledIds = placed.changeIds;
                return;
              }
              state.changeIds = placed.changeIds;
              await recordCreated(actor, placed.intents, placed.changeIds);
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

    if (outcome.status === 'succeeded' && state.cancelledIds !== undefined) {
      return { result: 'discarded', changeIds: state.cancelledIds, warnings: [] };
    }
    if (outcome.status === 'succeeded' && state.changeIds !== undefined) {
      return {
        result: 'applied',
        changeIds: state.changeIds,
        warnings: state.warnings,
        ...(state.copyCreatedAt ? { copyCreatedAt: state.copyCreatedAt.toISOString() } : {}),
      };
    }
    // A request that fails saves nothing: the changes do not stay behind as pending ones.
    if (state.changeIds !== undefined) {
      await repository.markDiscarded(state.changeIds, actor.id).catch((error: unknown) => {
        logger.error({ err: error }, 'could not discard the changes of a write that failed');
      });
      await publishCount();
    }
    if (state.failure instanceof Error) throw state.failure;
    throw new AppError('INTERNAL_ERROR', 'The write did not finish');
  }

  async function planUndo(): Promise<UndoPlan | null> {
    return undoPlanOf(await repository.listAppliedSets(await cycle.lastReachedOn()));
  }

  interface Restored {
    keys: StoredKey[];
    skipped: { key: string; reason: string }[];
    externalEdit: boolean;
  }

  // The lines of the district.ini go back to what they were before the cycle, whatever they are now.
  async function restoreIni(keys: readonly UndoKey[]): Promise<Restored> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const file = await files.readConfigFile(FILE);
      let text: string;
      let current: ModLines;
      try {
        current = readModLines(file.text);
        const next = { ...current };
        for (const { key, restore } of keys) {
          next[LIST_OF_KEY[key as AppliedKey['key']]] = restore === '' ? [] : restore.split(';');
        }
        text = replaceModLines(file.text, next);
      } catch (error) {
        throw fileProblem(error);
      }

      const valueOf = (key: string) => join(current[LIST_OF_KEY[key as AppliedKey['key']]]);
      if (text !== file.text) {
        try {
          await files.replaceConfigFile(FILE, { expectedSha256: file.sha256, text });
        } catch (error) {
          if (error instanceof AppError && error.code === 'FILE_CHANGED' && attempt === 0) continue;
          throw error;
        }
      }
      return {
        keys: keys.flatMap(({ key, restore }) =>
          valueOf(key) === restore
            ? []
            : [{ file: FILE, key, previous: valueOf(key), applied: restore } as StoredKey],
        ),
        skipped: [],
        externalEdit: keys.some(({ key, lastApplied }) => valueOf(key) !== lastApplied),
      };
    }
    throw new AppError('FILE_CHANGED', 'The file changed again while it was being written');
  }

  // The options of the SandboxVars.lua go back with the literal they had, byte for byte. An option
  // the game took out of the file, or a literal that is not readable, is left out and listed: the
  // person is in a failed start without a shell, so what can go back goes back.
  async function restoreSandbox(keys: readonly UndoKey[]): Promise<Restored> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const file = await files.readConfigFile(SANDBOX_FILE);
      let found: Map<string, string>;
      let result: ReturnType<typeof restoreSandboxLiterals>;
      try {
        found = new Map(readSandboxVars(file.text).map((entry) => [entry.path, entry.literal]));
        result = restoreSandboxLiterals(
          file.text,
          keys.map(({ key, restore }) => ({ path: key, literal: restore })),
        );
      } catch (error) {
        throw fileProblem(error);
      }

      if (result.text !== file.text) {
        try {
          await files.replaceConfigFile(SANDBOX_FILE, {
            expectedSha256: file.sha256,
            text: result.text,
          });
        } catch (error) {
          if (error instanceof AppError && error.code === 'FILE_CHANGED' && attempt === 0) continue;
          throw error;
        }
      }
      const back = new Set(result.restored);
      const skipped = new Set(result.skipped.map(({ path }) => path));
      return {
        keys: keys.flatMap(({ key, restore }) => {
          const now = found.get(key);
          return back.has(key) && now !== undefined && now !== restore
            ? [{ file: SANDBOX_FILE, key, previous: now, applied: restore }]
            : [];
        }),
        skipped: result.skipped.map(({ path, reason }) => ({ key: path, reason })),
        // Only an option that was there and was not put back by something else.
        externalEdit: keys.some(
          ({ key, lastApplied }) => !skipped.has(key) && !sameLiteral(found.get(key), lastApplied),
        ),
      };
    }
    throw new AppError('FILE_CHANGED', 'The file changed again while it was being written');
  }

  // With the container stopped: the keys of the last cycle go back to what they were before it,
  // in each file that has some (the one that has none is not even read), whatever they are now (an
  // edit made outside is recorded, not refused). The district.ini goes first. If the second file
  // fails, the first stays restored and doing it again finishes: what is already back is not
  // touched.
  async function restoreFiles(context: OperationContext) {
    await assertStopped();
    const plan = await planUndo();
    if (!plan) throw new AppError('NOTHING_TO_UNDO', 'There is nothing to undo');

    const appliedKeys: StoredKey[] = [];
    const skipped: Restored['skipped'] = [];
    let externalEdit = false;
    for (const [name, restoreFile] of [
      [FILE, restoreIni],
      [SANDBOX_FILE, restoreSandbox],
    ] as const) {
      const keys = plan.keys.filter((key) => key.file === name);
      if (keys.length === 0) continue;
      const restored = await restoreFile(keys);
      appliedKeys.push(...restored.keys);
      skipped.push(...restored.skipped);
      externalEdit ||= restored.externalEdit;
    }

    await repository.createUndoSet({
      undoOf: plan.sets.map((set) => set.id),
      appliedKeys,
      operationId: context.operationId,
    });
    const names = optionNames(plan.sets);
    const settings = plan.keys
      .filter((key) => key.file === SANDBOX_FILE)
      .slice(0, DISCARD_LIST_MAX)
      .map(({ key }) => ({
        key: key.slice(0, DISCARD_TITLE_MAX * 2),
        name: (names.get(key) ?? key).slice(0, DISCARD_TITLE_MAX),
      }));
    await record({
      actor: context.requestedBy.kind === 'user' ? context.requestedBy.id : 'system',
      action: 'changes.undone',
      details: {
        operationId: context.operationId,
        keys: plan.keys.slice(0, DISCARD_LIST_MAX).map(({ key }) => key),
        sets: plan.sets.slice(0, DETAILS_LIST_MAX).map((set) => set.id),
        changes: plan.sets.reduce((total, set) => total + set.changes.length, 0),
        ...(settings.length === 0 ? {} : { settings }),
        ...(skipped.length === 0
          ? {}
          : {
              skipped: skipped
                .slice(0, DISCARD_LIST_MAX)
                .map(({ key, reason }) => ({ key, reason })),
            }),
        ...(externalEdit ? { externalEdit: true } : {}),
      },
    });
  }

  async function submitMany(
    input: readonly ChangeIntent[],
    actor: Author,
    ip?: string,
    options: SubmitManyOptions = {},
  ): Promise<SubmitManyResult> {
    if (actor.kind !== 'user') throw new AppError('FORBIDDEN', 'Only a person asks for a change');
    if (input.length === 0 || input.length > WORLD_CHANGES_MAX) {
      throw new AppError('VALIDATION_ERROR', 'The request has no changes or too many');
    }
    const parsed = input.map((intent) => ChangeIntent.safeParse(intent));
    const intents = parsed.flatMap((result) => (result.success ? [result.data] : []));
    const targets = new Set(intents.map(targetOf));
    if (intents.length !== input.length || targets.size !== intents.length) {
      throw new AppError('VALIDATION_ERROR', 'The changes are not valid');
    }

    // Writing only with the server off; any other state, pending changes, with no file read.
    const replace = new Set(options.replace);
    if (supervisor.state().status !== 'off') return savePending(intents, actor, replace);
    return writeNow(intents, actor, ip, replace);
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
        keys: plan.keys.map(({ file, key }) =>
          file === FILE
            ? { file: FILE, key: key as AppliedKey['key'] }
            : { file: SANDBOX_FILE, key },
        ),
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
          run: restoreFiles,
        },
      );
      return { operationId: handle.operation.id };
    },

    submitMany,

    async submit(input, actor, ip, options = {}) {
      const parsed = ModChangeIntent.safeParse(input);
      if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'The change is not valid');

      const target = targetOf(parsed.data);
      const many = await submitMany([parsed.data], actor, ip, {
        replace: options.replace === true ? [target] : [],
      });
      const [changeId] = many.changeIds;
      if (changeId === undefined) throw new AppError('INTERNAL_ERROR', 'The change was not saved');
      const { result, warnings, copyCreatedAt } = many;
      return { result, changeId, warnings, ...(copyCreatedAt ? { copyCreatedAt } : {}) };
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

      // Per file: has it the values that the interrupted application was going to write?
      const saved = open.appliedKeys ?? [];
      let written: StoredKey[] = [];
      try {
        for (const name of new Set(saved.map((key) => key.file))) {
          const content = await files.readConfigFile(name);
          const plan =
            name === FILE ? planIni(content, []) : planSandbox(content, [], validateSandbox);
          written = written.concat(saved.filter((key) => key.file === name && plan.holds(key)));
        }
      } catch (error) {
        written = [];
        logger.warn({ err: error }, 'could not compare the files with the interrupted application');
      }
      const done = written.length === saved.length;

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
        // What was written stays saved, so the next attempt keeps the value of before.
        logger.info({ setId: open.id }, 'the interrupted application was not written: pending');
        await repository.reopen(open.id, written).catch((error: unknown) => {
          logger.error(
            { err: error, setId: open.id },
            'could not take the change set back to pending',
          );
        });
      }
      await publishCount();
    },

    async hasPending() {
      return (await repository.listPending()).length > 0;
    },
  };
}
