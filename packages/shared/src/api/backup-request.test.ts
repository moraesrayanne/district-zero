import { describe, expect, it } from 'vitest';
import { BackupRequestResponse } from './backups';

describe('BackupRequestResponse', () => {
  it('accepts a request made now', () => {
    expect(
      BackupRequestResponse.safeParse({
        requestedAt: '2026-03-04T05:00:00.000Z',
        state: 'requested',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a state it does not know', { requestedAt: '2026-03-04T05:00:00.000Z', state: 'done' }],
    ['a missing instant', { state: 'requested' }],
    [
      'a field that is not in the contract',
      { requestedAt: '2026-03-04T05:00:00.000Z', state: 'requested', by: 'x' },
    ],
  ])('refuses %s', (_, body) => {
    expect(BackupRequestResponse.safeParse(body).success).toBe(false);
  });
});
