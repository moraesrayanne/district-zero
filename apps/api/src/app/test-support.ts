import { CSRF_HEADER, CSRF_HEADER_VALUE, type Role } from '@dz/shared';
import { createSessions, SESSION_COOKIE, type SessionsService } from '../modules/auth';
import { type SessionStage } from '../modules/auth/schema';
import { createFakeClock, type FakeClock } from '../platform/clock';
import { createTestDatabase, type TestDatabase } from '../platform/db/test-database';
import { type ProtectionDeps } from './session-protection';

// Not exported by any index: for tests only, so it must not end up in the bundle.
export const TEST_ORIGIN = 'https://painel.example.test';

export interface SecurityFixture {
  database: TestDatabase;
  clock: FakeClock;
  sessions: SessionsService;
  protection: ProtectionDeps;
  addUser(username: string, role?: Role): number;
  // A session made by the service, as the login will make it. Returns the `Cookie` header value.
  signIn(userId: number, stage?: SessionStage): Promise<string>;
  // The headers a browser of the panel sends with a request that is not a GET.
  browserHeaders(cookie?: string): Record<string, string>;
  cleanup(): void;
}

// A real (temporary) database, a fake clock and the real sessions service: what the protection
// needs to be tested end to end without a login.
export function createSecurityFixture(): SecurityFixture {
  const database = createTestDatabase();
  const clock = createFakeClock();
  const sessions = createSessions(database.db, { clock });

  return {
    database,
    clock,
    sessions,
    protection: { sessions, publicOrigin: TEST_ORIGIN },

    addUser(username, role = 'admin') {
      const now = clock.now().getTime();
      const { lastInsertRowid } = database.client
        .prepare(
          `INSERT INTO users (username, password_hash, must_change_password, role,
                              password_changed_at, created_at, updated_at)
           VALUES (?, 'x', 0, ?, ?, ?, ?)`,
        )
        .run(username, role, now, now, now);
      return Number(lastInsertRowid);
    },

    async signIn(userId, stage = 'active') {
      const { token } = await sessions.create(userId, stage);
      return `${SESSION_COOKIE}=${token}`;
    },

    browserHeaders(cookie) {
      return {
        origin: TEST_ORIGIN,
        [CSRF_HEADER.toLowerCase()]: CSRF_HEADER_VALUE,
        ...(cookie === undefined ? {} : { cookie }),
      };
    },

    cleanup: () => database.cleanup(),
  };
}
