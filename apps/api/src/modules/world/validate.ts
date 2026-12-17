import { type SandboxValue, type SettingProblem } from '@dz/shared';
import { AppError } from '../../core/errors/app-error';
import { isWritableText, type LuaEntry } from '../../core/lua';
import { type WorldRules } from './ports';
import { WORLD_RULES } from './rules';

export interface RequestedChange {
  key: string;
  value: SandboxValue;
}

// `unknown`: the file has no such option; `read-only`: the option is not the person's to change.
export type ProblemReason = SettingProblem['reason'] | 'unknown' | 'read-only';
export interface ValidationProblem {
  key: string;
  reason: ProblemReason;
}

// The most places after the point that the screen lets the person type.
const MAX_DECIMALS = 3;

function decimalsOf(value: number): number {
  const [, places = ''] = String(value).split('.');
  return places.length;
}

// Why a value does not fit the option, or undefined when it does. The limits and the list are the
// ones of the comment in the file; an option without a comment (a mod) only has its type.
function reasonFor(entry: LuaEntry, value: SandboxValue): SettingProblem['reason'] | undefined {
  if (typeof value !== entry.kind) return 'type';
  if (typeof value === 'boolean') return undefined;
  if (typeof value === 'string') return isWritableText(value) ? undefined : 'text';
  if (!Number.isFinite(value)) return 'type';

  const { choices, min, max, type } = entry.meta;
  if (choices !== undefined) {
    const known = choices.some((choice) => choice.value === value);
    return Number.isInteger(value) && known ? undefined : 'choice';
  }
  if (type === 'integer' && !Number.isInteger(value)) return 'type';
  if (decimalsOf(value) > MAX_DECIMALS) return 'decimals';
  if (min !== undefined && value < min) return 'min';
  if (max !== undefined && value > max) return 'max';
  return undefined;
}

// Every problem of the request at once, each with its key: the request is refused whole, so the
// screen can mark them all. Never trusts the front: it checks against the file as it is now.
export function validateChanges(
  requested: readonly RequestedChange[],
  entries: readonly LuaEntry[],
  rules: WorldRules = WORLD_RULES,
): ValidationProblem[] {
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));

  return requested.flatMap(({ key, value }): ValidationProblem[] => {
    const entry = byPath.get(key);
    if (entry === undefined) return [{ key, reason: 'unknown' }];
    if (rules.readOnlyOf(key) !== undefined) return [{ key, reason: 'read-only' }];
    const reason = reasonFor(entry, value);
    return reason === undefined ? [] : [{ key, reason }];
  });
}

// The error that a list of problems is, or undefined when there is none: a read-only option first,
// then an unknown one, then the values that do not fit (with the reason of each). Only keys and
// reasons, never a value.
export function errorOf(problems: readonly ValidationProblem[]): AppError | undefined {
  const keysOf = (reason: ProblemReason) =>
    problems.filter((problem) => problem.reason === reason).map((problem) => problem.key);

  const readOnly = keysOf('read-only');
  if (readOnly.length > 0) {
    return new AppError('SETTING_READ_ONLY', 'An option of the request is read only', {
      details: { keys: readOnly },
    });
  }
  const unknown = keysOf('unknown');
  if (unknown.length > 0) {
    return new AppError('SETTING_UNKNOWN', 'An option of the request is not in the file', {
      details: { keys: unknown },
    });
  }
  const invalid = problems.flatMap(({ key, reason }) =>
    reason === 'unknown' || reason === 'read-only' ? [] : [{ key, reason }],
  );
  if (invalid.length === 0) return undefined;
  return new AppError('SETTING_VALUE_INVALID', 'A value of the request does not fit its option', {
    details: { problems: invalid },
  });
}
