import { type SessionInfo } from './sessions';
import { type SessionStage } from './schema';

// What a route requires of the session. `public` needs none; the others need exactly that stage.
// A route that declares nothing gets `active`, so a new route is born protected.
export type AccessLevel = 'public' | SessionStage;

export const DEFAULT_ACCESS: AccessLevel = 'active';

// Who may use a route that needs an `active` session (ADR-0018): `any` is every profile, `admin`
// only the Administrator. A route that changes something must say which, so a new one cannot be
// born open by forgetting; the reads default to `any`.
export type Permission = 'any' | 'admin';

export const DEFAULT_PERMISSION: Permission = 'any';

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: AccessLevel;
    permission?: Permission;
  }

  interface FastifyRequest {
    // The valid session of the request's cookie, at any stage; null when there is none.
    session: SessionInfo | null;
    // The cookie names a session that ended or expired (and the response clears it).
    sessionExpired: boolean;
  }
}
