import { Role } from '@dz/shared';
import { UnknownRoleError } from './errors';

// A profile the code does not know is an error, never an `admin`: the permission must not widen by
// accident.
export function readRole(userId: number, value: unknown): Role {
  const parsed = Role.safeParse(value);
  if (!parsed.success) throw new UnknownRoleError(userId, value);
  return parsed.data;
}
