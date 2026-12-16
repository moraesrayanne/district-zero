import {
  AutoShutdownBody,
  type AutoShutdownInvalidDetails,
  type AutoShutdownBody as AutoShutdownBodyType,
} from '@dz/shared';
import { AppError } from '../../core/errors/app-error';

type Issue = { code: string; path: PropertyKey[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describeIssue(issue: Issue, body: unknown): AutoShutdownInvalidDetails {
  const [field] = issue.path;
  if (field === 'enabled') return { field: 'enabled', reason: 'wrong_type' };
  if (field === 'minutes') {
    if (issue.code === 'too_small' || issue.code === 'too_big') {
      return { field: 'minutes', reason: 'out_of_range' };
    }
    // A number that is not an integer (30.5) is a number off the step; text or null is a type.
    const isNumber = isRecord(body) && typeof body.minutes === 'number';
    if (issue.code === 'invalid_type' && !isNumber)
      return { field: 'minutes', reason: 'wrong_type' };
    return { field: 'minutes', reason: 'not_a_step' };
  }
  if (issue.code === 'unrecognized_keys') return { field: 'body', reason: 'unknown_key' };
  if (issue.code === 'invalid_type') {
    return { field: 'body', reason: body === undefined || body === null ? 'empty' : 'wrong_type' };
  }
  return { field: 'body', reason: 'empty' };
}

// The problem a person can fix first: a wrong value of a field, then a key that does not exist,
// then a body with nothing in it.
const PRIORITY = ['wrong_type', 'out_of_range', 'not_a_step', 'unknown_key', 'empty'] as const;

// Checks a body against the contract and says which field is wrong and why, so the card can show
// the allowed range. The body is never echoed back.
export function parseAutoShutdownBody(body: unknown): AutoShutdownBodyType {
  const result = AutoShutdownBody.safeParse(body);
  if (result.success) return result.data;

  const [details] = result.error.issues
    .map((issue) => describeIssue(issue, body))
    .sort((a, b) => PRIORITY.indexOf(a.reason) - PRIORITY.indexOf(b.reason));
  throw new AppError('AUTO_SHUTDOWN_INVALID', 'Invalid automatic shutdown settings', {
    details: details ?? { field: 'body', reason: 'empty' },
  });
}
