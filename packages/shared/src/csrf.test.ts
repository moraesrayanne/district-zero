import { describe, expect, it } from 'vitest';

import { CSRF_HEADER, CSRF_HEADER_VALUE } from './csrf';

describe('CSRF header', () => {
  it('is a valid header name and a non-empty value', () => {
    expect(() => new Headers({ [CSRF_HEADER]: CSRF_HEADER_VALUE })).not.toThrow();
    expect(new Headers({ [CSRF_HEADER]: CSRF_HEADER_VALUE }).get(CSRF_HEADER)).toBe('1');
  });
});
