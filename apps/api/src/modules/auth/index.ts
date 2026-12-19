import { type Db } from '../../platform/db';
import { createUserRepository } from './repository';
import {
  createAccountService,
  type AccountService,
  type AccountServiceDeps,
} from './account-service';
import {
  createFirstAccessService,
  type FirstAccessService,
  type FirstAccessServiceDeps,
} from './first-access-service';
import { createLoginService, type LoginService, type LoginServiceDeps } from './login-service';
import {
  createPasswordConfirmation as buildPasswordConfirmation,
  type PasswordConfirmation,
  type PasswordConfirmationDeps,
} from './password-confirmation';
import { createAuthService, type AuthService, type AuthServiceDeps } from './service';
import { createSessionRepository } from './session-repository';
import { createSessionsService, type SessionsDeps, type SessionsService } from './sessions';

export type { AccessLevel, Permission } from './access';
export { DEFAULT_ACCESS, DEFAULT_PERMISSION } from './access';
export {
  InvalidUsernameError,
  LastAdminError,
  SecretDecryptionError,
  UserNotFoundError,
  UsernameTakenError,
} from './errors';
export { createAccountRoutes } from './account-routes';
export type { AccountService } from './account-service';
export type { FirstAccessService } from './first-access-service';
export type { LoginService } from './login-service';
export {
  createFakePasswordConfirmation,
  type FakePasswordConfirmation,
  type PasswordConfirmation,
} from './password-confirmation';
export type { PasswordHasher, SecretCipher } from './ports';
export { createAuthRoutes } from './routes';
export type {
  AuthService,
  CreatedUser,
  ResetUserResult,
  TotpConfirmation,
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

export function createFirstAccess(
  db: Db,
  deps: Omit<FirstAccessServiceDeps, 'repository'>,
): FirstAccessService {
  return createFirstAccessService({ ...deps, repository: createUserRepository(db) });
}

// The password asked again on a sensitive action (AUT-07), for the modules that have one.
export function createPasswordConfirmation(
  db: Db,
  deps: Omit<PasswordConfirmationDeps, 'repository'>,
): PasswordConfirmation {
  return buildPasswordConfirmation({ ...deps, repository: createUserRepository(db) });
}

// Password, 2FA and sessions of the person who is signed in (/api/account).
export function createAccount(
  db: Db,
  deps: Omit<AccountServiceDeps, 'repository'>,
): AccountService {
  return createAccountService({ ...deps, repository: createUserRepository(db) });
}
