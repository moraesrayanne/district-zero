import { type Db } from '../../platform/db';
import { createUserRepository } from './repository';
import { createLoginService, type LoginService, type LoginServiceDeps } from './login-service';
import { createAuthService, type AuthService, type AuthServiceDeps } from './service';
import { createSessionRepository } from './session-repository';
import { createSessionsService, type SessionsDeps, type SessionsService } from './sessions';

export type { AccessLevel } from './access';
export { DEFAULT_ACCESS } from './access';
export {
  InvalidUsernameError,
  SecretDecryptionError,
  UserNotFoundError,
  UsernameTakenError,
} from './errors';
export type { LoginService } from './login-service';
export type { PasswordHasher, SecretCipher } from './ports';
export { createAuthRoutes } from './routes';
export type {
  AuthService,
  CreatedUser,
  ResetUserResult,
  TotpTarget,
  TotpVerification,
} from './service';
export {
  clearSessionCookie,
  readSessionToken,
  SESSION_COOKIE,
  setSessionCookie,
} from './session-cookie';
export type {
  IssuedSession,
  ResolvedSession,
  SessionInfo,
  SessionOrigin,
  SessionsService,
} from './sessions';

// The only thing other modules, the composition roots and the CLI know about the auth module.
export function createAuth(db: Db, deps: Omit<AuthServiceDeps, 'repository'>): AuthService {
  return createAuthService({ ...deps, repository: createUserRepository(db) });
}

export function createSessions(db: Db, deps: Omit<SessionsDeps, 'repository'>): SessionsService {
  return createSessionsService({ ...deps, repository: createSessionRepository(db) });
}

export function createLogin(db: Db, deps: Omit<LoginServiceDeps, 'repository'>): LoginService {
  return createLoginService({ ...deps, repository: createUserRepository(db) });
}
