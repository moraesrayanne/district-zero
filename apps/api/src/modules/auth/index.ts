import { type Db } from '../../platform/db';
import { createUserRepository } from './repository';
import { createAuthService, type AuthService, type AuthServiceDeps } from './service';

export { InvalidUsernameError, UsernameTakenError } from './errors';
export type { PasswordHasher } from './ports';
export type { AuthService, CreatedUser } from './service';

// The only thing other modules, the composition roots and the CLI know about the auth module.
export function createAuth(db: Db, deps: Omit<AuthServiceDeps, 'repository'>): AuthService {
  return createAuthService({ ...deps, repository: createUserRepository(db) });
}
