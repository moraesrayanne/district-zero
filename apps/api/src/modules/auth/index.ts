import { type Db } from '../../platform/db';
import { createUserRepository } from './repository';
import { createAuthService, type AuthService, type AuthServiceDeps } from './service';

export {
  InvalidUsernameError,
  SecretDecryptionError,
  UserNotFoundError,
  UsernameTakenError,
} from './errors';
export type { PasswordHasher, SecretCipher } from './ports';
export type { AuthService, CreatedUser, TotpTarget, TotpVerification } from './service';

// The only thing other modules, the composition roots and the CLI know about the auth module.
export function createAuth(db: Db, deps: Omit<AuthServiceDeps, 'repository'>): AuthService {
  return createAuthService({ ...deps, repository: createUserRepository(db) });
}
