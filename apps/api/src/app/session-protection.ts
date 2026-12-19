import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@dz/shared';
import fastifyCookie from '@fastify/cookie';
import { type FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { AppError } from '../core/errors/app-error';
import {
  clearSessionCookie,
  DEFAULT_ACCESS,
  DEFAULT_PERMISSION,
  readSessionToken,
  setSessionCookie,
  type AccessLevel,
  type Permission,
  type SessionsService,
} from '../modules/auth';

export interface ProtectionDeps {
  sessions: Pick<SessionsService, 'resolve'>;
  // Exactly what the browser sends in `Origin` for the panel, such as https://painel.exemplo.com.
  publicOrigin: string;
  // Told about every request refused for the profile of the user, so it can go to the Activity.
  // A failure here never turns the refusal into another error.
  onPermissionDenied?: (denial: PermissionDenial) => void | Promise<void>;
}

export interface PermissionDenial {
  userId: number;
  method: string;
  // The pattern of the route (`/api/mods/:workshopId/remove`), never the address that was asked:
  // the parameters are not worth keeping.
  route: string;
  ip: string;
}

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_HEADER_NAME = CSRF_HEADER.toLowerCase();

// Three layers (architecture section 8): the cookie is SameSite=Strict, the body is JSON only, and
// here a request that changes something must carry our own header and come from our own origin.
function assertSameOrigin(request: FastifyRequest, publicOrigin: string) {
  if (SAFE_METHODS.has(request.method)) return;
  if (request.headers[CSRF_HEADER_NAME] !== CSRF_HEADER_VALUE) {
    throw new AppError('CSRF_REJECTED', `The ${CSRF_HEADER} header is missing`);
  }

  // Browsers always send Origin on a POST; Sec-Fetch-Site covers the ones that leave it out.
  const { origin } = request.headers;
  const sameOrigin =
    origin === undefined
      ? request.headers['sec-fetch-site'] === 'same-origin'
      : origin === publicOrigin;
  if (!sameOrigin) throw new AppError('CSRF_REJECTED', 'The request does not come from this site');
}

// Who may use a route that asks for `required`, given the session of the request.
function assertAccess(request: FastifyRequest, required: AccessLevel) {
  if (required === 'public') return;

  const { session } = request;
  if (!session) {
    if (request.sessionExpired) throw new AppError('SESSION_EXPIRED', 'The session has ended');
    throw new AppError('UNAUTHORIZED', 'Sign in to continue');
  }
  if (session.stage === required) return;
  if (session.stage === 'first_access' && required === 'active') {
    throw new AppError('FIRST_ACCESS_REQUIRED', 'Finish the first access to continue');
  }
  throw new AppError('UNAUTHORIZED', 'Sign in to continue');
}

// The profile of the session against what the route asks (ADR-0018). The only place that decides.
async function assertPermission(
  request: FastifyRequest,
  required: Permission,
  onDenied: ProtectionDeps['onPermissionDenied'],
) {
  const { session } = request;
  if (required === 'any' || !session || session.role === 'admin') return;

  try {
    await onDenied?.({
      userId: session.userId,
      method: request.method,
      route: request.routeOptions.url ?? request.url,
      ip: request.ip,
    });
  } catch {
    // The refusal below is the answer; a record that could not be written does not change it.
  }
  throw new AppError('PERMISSION_DENIED', 'Seu perfil não permite fazer isso.');
}

// Runs before the body is read, for every route (the unknown ones included), so a route cannot
// forget it. GET never changes anything on the server, in any module: that is what lets the CSRF
// check skip it.
export const sessionProtection = fp<ProtectionDeps>(
  async (app, { sessions, publicOrigin, onPermissionDenied }) => {
    await app.register(fastifyCookie);

    // A route that changes something and does not say who may use it is a mistake, found when
    // the app starts: it never reaches a user.
    const unmarked: string[] = [];
    app.addHook('onRoute', (route) => {
      const config = route.config;
      if ((config?.access ?? DEFAULT_ACCESS) !== 'active' || config?.permission !== undefined)
        return;
      const methods = [route.method].flat();
      if (methods.every((method) => SAFE_METHODS.has(method))) return;
      unmarked.push(`${methods.join(', ')} ${route.url}`);
    });
    app.addHook('onReady', () => {
      if (unmarked.length === 0) return;
      throw new Error(
        `these routes must say who may use them (config.permission): ${unmarked.join('; ')}`,
      );
    });

    app.addHook('onRequest', async (request, reply) => {
      assertSameOrigin(request, publicOrigin);

      const token = readSessionToken(request);
      const resolved = token === undefined ? undefined : await sessions.resolve(token);
      if (resolved?.kind === 'valid') {
        request.session = resolved.session;
        if (token !== undefined && resolved.refreshedMaxAgeSeconds !== undefined) {
          setSessionCookie(reply, { token, maxAgeSeconds: resolved.refreshedMaxAgeSeconds });
        }
      }
      if (resolved?.kind === 'expired') {
        request.sessionExpired = true;
        clearSessionCookie(reply);
      }

      // A path with no route has nothing to protect: it answers 404 to everyone.
      if (request.is404) return;
      const { access = DEFAULT_ACCESS, permission = DEFAULT_PERMISSION } =
        request.routeOptions.config;
      assertAccess(request, access);
      if (access === 'active') await assertPermission(request, permission, onPermissionDenied);
    });
  },
  { name: 'session-protection' },
);
