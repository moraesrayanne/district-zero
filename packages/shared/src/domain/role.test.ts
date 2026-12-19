import { describe, expect, it } from 'vitest';
import { Role, ROLES } from './role';

describe('Role', () => {
  it('has the two fixed profiles', () => {
    expect(ROLES).toEqual(['admin', 'operator']);
    for (const role of ROLES) expect(Role.parse(role)).toBe(role);
  });

  it.each(['', 'Admin', 'root', 'viewer', 'admin '])('refuses %j', (value) => {
    expect(Role.safeParse(value).success).toBe(false);
  });
});
