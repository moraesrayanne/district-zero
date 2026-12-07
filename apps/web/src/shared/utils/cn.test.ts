import { describe, expect, it } from 'vitest';

import { cn } from './cn';

describe('cn', () => {
  it('joins truthy classes and skips falsy values', () => {
    expect(cn('p-card', false, undefined, 'text-text-1')).toBe('p-card text-text-1');
  });

  it('lets the last conflicting utility win', () => {
    expect(cn('bg-surface-1', 'bg-surface-2')).toBe('bg-surface-2');
  });
});
