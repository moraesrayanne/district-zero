import { describe, expect, it } from 'vitest';

import { STATE_TONES } from './server-status';

describe('STATE_TONES', () => {
  it('lists each tone once', () => {
    expect(new Set(STATE_TONES).size).toBe(STATE_TONES.length);
    expect(STATE_TONES).toEqual(['on', 'off', 'busy', 'failed']);
  });
});
