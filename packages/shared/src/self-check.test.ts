import { describe, expect, it } from 'vitest';

import { SELF_CHECK_REASONS, SelfCheckResult } from './self-check';

describe('SelfCheckResult', () => {
  it.each([
    { ok: true },
    { ok: false, failures: [{ dir: 'server', reason: 'NOT_WRITABLE' }] },
    {
      ok: false,
      failures: [
        { dir: 'logs', reason: 'MISSING_DIR' },
        { dir: 'run', reason: 'TIMEOUT' },
      ],
    },
  ])('accepts %j', (value) => {
    expect(SelfCheckResult.safeParse(value).success).toBe(true);
  });

  it.each([
    { ok: false },
    { ok: false, failures: [] },
    { ok: false, failures: [{ dir: '/var/lib/zomboid', reason: 'NOT_WRITABLE' }] },
    { ok: false, failures: [{ dir: 'server', reason: 'SOMETHING_ELSE' }] },
  ])('rejects %j', (value) => {
    expect(SelfCheckResult.safeParse(value).success).toBe(false);
  });

  it('has a reason for every failure the checks can report', () => {
    expect(SELF_CHECK_REASONS).toEqual([
      'MISSING_DIR',
      'NOT_READABLE',
      'NOT_WRITABLE',
      'RENAME_FAILED',
      'OWNER_MISMATCH',
      'INI_NOT_FOUND',
      'TIMEOUT',
    ]);
  });
});
