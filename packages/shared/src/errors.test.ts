import { describe, expect, it } from 'vitest';

import { ERROR_CODES, ErrorCode, ErrorResponse, ValidationIssue } from './errors';

describe('ErrorCode', () => {
  it.each(ERROR_CODES)('accepts %s', (code) => {
    expect(ErrorCode.safeParse(code).success).toBe(true);
  });

  it.each(['SOMETHING_ELSE', 'not_found', '', 404, null])('rejects %j', (value) => {
    expect(ErrorCode.safeParse(value).success).toBe(false);
  });
});

describe('ErrorResponse', () => {
  it.each([
    { code: 'NOT_FOUND', message: 'Route not found' },
    { code: 'CONFLICT', message: 'Name already taken', details: { field: 'name' } },
    {
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: [{ path: 'modIds.0', issue: 'too_small' }],
    },
  ])('accepts %j', (value) => {
    expect(ErrorResponse.safeParse(value).success).toBe(true);
  });

  it.each([
    { code: 'UNKNOWN_CODE', message: 'x' },
    { code: 'NOT_FOUND' },
    { message: 'x' },
    { code: 'NOT_FOUND', message: 42 },
    null,
  ])('rejects %j', (value) => {
    expect(ErrorResponse.safeParse(value).success).toBe(false);
  });
});

describe('ValidationIssue', () => {
  it('accepts a path and an issue kind', () => {
    expect(ValidationIssue.safeParse({ path: 'modIds.0', issue: 'too_small' }).success).toBe(true);
  });

  it('rejects an issue without a path', () => {
    expect(ValidationIssue.safeParse({ issue: 'too_small' }).success).toBe(false);
  });
});
