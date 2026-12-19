import { createHash, randomBytes } from 'node:crypto';
import { type FirstAccessStep, type Role } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { readRole } from './role';
import { type SessionStage } from './schema';
import { type SessionRepository, type SessionRow } from './session-repository';

// What the list of sessions of an account shows; never the IP nor the token.
export interface OpenSession {
  id: number;
  createdAt: Date;
  lastUsedAt: Date;
  userAgent: string | null;
}

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

// How long each stage lasts. `active` slides with use (AUT-06); the two login stages are counted
// from the creation, so a half-done login cannot be kept alive.
export const SESSION_TTL_MS: Record<SessionStage, number> = {
  active: 30 * DAY_MS,
  totp_required: 10 * MINUTE_MS,
  first_access: 30 * MINUTE_MS,
};

// A session in use writes `last_used_at` at most this often, so a request is not a write.
export const LAST_USED_REFRESH_MS = 5 * MINUTE_MS;

// A finished or expired session stays this long before the cleanup removes it.
export const STALE_GRACE_MS = DAY_MS;

export const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const MAX_USER_AGENT_LENGTH = 256;

// What a request handler may know about the session of the request; never the token.
export interface SessionInfo {
  id: number;
  userId: number;
  username: string;
  role: Role;
  stage: SessionStage;
}

// The token exists in text only here and in the cookie it becomes.
export interface IssuedSession {
  token: string;
  maxAgeSeconds: number;
}

export interface SessionOrigin {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export type ResolvedSession =
  // `refreshedMaxAgeSeconds` is set when the cookie must be sent again to keep the 30 days.
  | { kind: 'valid'; session: SessionInfo; refreshedMaxAgeSeconds?: number }
  // The token is ours, but the session ended: it expired or someone signed out.
  | { kind: 'expired' }
  // Not a token we know; the same as no cookie at all.
  | { kind: 'unknown' };

export interface SessionsService {
  create(userId: number, stage: SessionStage, origin?: SessionOrigin): Promise<IssuedSession>;
  // A malformed token is `unknown` without touching the database.
  resolve(token: string): Promise<ResolvedSession>;
  // Ends the session and issues a new token at the new stage, so a token seen at a weaker stage
  // is worth nothing afterwards. Undefined when the session had already ended.
  promote(sessionId: number, stage: SessionStage): Promise<IssuedSession | undefined>;
  // False when it had already ended.
  revoke(sessionId: number, reason: string): Promise<boolean>;
  // Every open session of the user, except one when given (the current one). Returns how many.
  revokeAllOfUser(userId: number, options?: { except?: number; reason?: string }): Promise<number>;
  // The `active` sessions of the user that still let them in, the most recently used first.
  listActive(userId: number): Promise<OpenSession[]>;
  // Of the given sessions, the ids that still let their owner in. One query for all of them.
  filterValid(ids: readonly number[]): Promise<Set<number>>;
  // Removes what ended or expired more than a day ago. Returns how many rows it removed.
  deleteStale(): Promise<number>;
  // Wipes the IP of the sessions created before `cutoff` (one that is kept alive by use keeps the
  // IP of its login otherwise). Returns how many sessions lost an IP.
  clearIpsCreatedBefore(cutoff: Date): Promise<number>;
  // Where a first-access session stands, for the answer of GET /api/auth/session.
  firstAccessStep(userId: number): Promise<FirstAccessStep>;
}

export interface SessionsDeps {
  repository: SessionRepository;
  clock: Clock;
  generateToken?: () => string;
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const newToken = () => randomBytes(TOKEN_BYTES).toString('base64url');

const cut = (value: string | undefined, length: number) => value?.slice(0, length) ?? null;

// When a session stops letting its owner in; a stage that slides counts from the last use.
export function expiresAt(row: Pick<SessionRow, 'stage' | 'createdAt' | 'lastUsedAt'>): number {
  const base = row.stage === 'active' ? row.lastUsedAt : row.createdAt;
  return base.getTime() + SESSION_TTL_MS[row.stage];
}

export function createSessionsService({
  repository,
  clock,
  generateToken = newToken,
}: SessionsDeps): SessionsService {
  const isValid = (row: SessionRow, now: Date) =>
    row.revokedAt === null && expiresAt(row) > now.getTime();

  const issue = (token: string, stage: SessionStage): IssuedSession => ({
    token,
    maxAgeSeconds: SESSION_TTL_MS[stage] / 1000,
  });

  return {
    async create(userId, stage, origin = {}) {
      const token = generateToken();
      await repository.insert({
        tokenHash: hashToken(token),
        userId,
        stage,
        ip: origin.ip ?? null,
        userAgent: cut(origin.userAgent, MAX_USER_AGENT_LENGTH),
        now: clock.now(),
      });
      return issue(token, stage);
    },

    async resolve(token) {
      if (!TOKEN_PATTERN.test(token)) return { kind: 'unknown' };

      const row = await repository.findByTokenHash(hashToken(token));
      if (!row) return { kind: 'unknown' };

      const now = clock.now();
      if (!isValid(row, now)) return { kind: 'expired' };

      const session = {
        id: row.id,
        userId: row.userId,
        username: row.username,
        role: readRole(row.userId, row.role),
        stage: row.stage,
      };
      const idle = now.getTime() - row.lastUsedAt.getTime();
      if (row.stage !== 'active' || idle <= LAST_USED_REFRESH_MS) return { kind: 'valid', session };

      await repository.touch(row.id, now);
      return {
        kind: 'valid',
        session,
        refreshedMaxAgeSeconds: SESSION_TTL_MS.active / 1000,
      };
    },

    async promote(sessionId, stage) {
      const token = generateToken();
      const replaced = await repository.replace(sessionId, 'promoted', {
        tokenHash: hashToken(token),
        stage,
        now: clock.now(),
      });
      return replaced ? issue(token, stage) : undefined;
    },

    revoke: (sessionId, reason) => repository.revoke(sessionId, reason, clock.now()),

    revokeAllOfUser: (userId, { except, reason = 'revoked' } = {}) =>
      repository.revokeAllOfUser(userId, except, reason, clock.now()),

    async listActive(userId) {
      const now = clock.now();
      const rows = await repository.findActiveOfUser(userId);
      return rows
        .filter((row) => isValid(row, now))
        .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime() || b.id - a.id)
        .map(({ id, createdAt, lastUsedAt, userAgent }) => ({
          id,
          createdAt,
          lastUsedAt,
          userAgent,
        }));
    },

    async filterValid(ids) {
      const now = clock.now();
      const rows = await repository.findOpenByIds(ids);
      return new Set(rows.filter((row) => isValid(row, now)).map((row) => row.id));
    },

    deleteStale() {
      const cutoff = clock.now().getTime() - STALE_GRACE_MS;
      const before = (ttl: number) => new Date(cutoff - ttl);
      return repository.deleteStale({
        revokedBefore: new Date(cutoff),
        activeLastUsedBefore: before(SESSION_TTL_MS.active),
        totpRequiredCreatedBefore: before(SESSION_TTL_MS.totp_required),
        firstAccessCreatedBefore: before(SESSION_TTL_MS.first_access),
      });
    },

    clearIpsCreatedBefore: (cutoff) => repository.clearIpsCreatedBefore(cutoff),

    // The password step comes first; once the password is changed, only the 2FA is missing.
    async firstAccessStep(userId) {
      return (await repository.mustChangePassword(userId)) ? 'password' : 'totp';
    },
  };
}
