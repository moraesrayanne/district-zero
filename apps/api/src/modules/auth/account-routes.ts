import {
  ChangePasswordBody,
  ConfirmTotpBody,
  ReconfigureTotpBody,
  ReconfigureTotpResponse,
  RevokeOthersResponse,
  SessionsResponse,
} from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type AccountService } from './account-service';
import { type PasswordConfirmation } from './password-confirmation';
import { setSessionCookie } from './session-cookie';
import { type SessionInfo, type SessionOrigin } from './sessions';

export interface AccountRoutesDeps {
  account: AccountService;
  passwordConfirmation: Pick<PasswordConfirmation, 'requirePasswordConfirmation'>;
}

const originOf = (request: FastifyRequest): SessionOrigin => ({
  ip: request.ip,
  userAgent: request.headers['user-agent'],
});

// The protection of the session lets only an `active` one through, so this is for the types.
function sessionOf(request: FastifyRequest): SessionInfo {
  if (!request.session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
  return request.session;
}

// `/api/account`: the person's own credentials and sessions. The data stays with the auth module.
export function createAccountRoutes({
  account,
  passwordConfirmation,
}: AccountRoutesDeps): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    const confirmed = passwordConfirmation.requirePasswordConfirmation();

    app.post(
      '/api/account/password',
      {
        schema: { body: ChangePasswordBody },
        preHandler: confirmed,
        config: { permission: 'any' },
      },
      async (request, reply) => {
        const issued = await account.changePassword(sessionOf(request), request.body.newPassword, {
          origin: originOf(request),
        });
        // The token of this session changed: the browser keeps the new one.
        setSessionCookie(reply, issued);
        return reply.code(204).send();
      },
    );

    app.post(
      '/api/account/totp',
      {
        schema: { body: ReconfigureTotpBody, response: { 200: ReconfigureTotpResponse } },
        preHandler: confirmed,
        config: { permission: 'any' },
      },
      async (request, reply) => {
        // The answer carries the secret: no browser or proxy may keep a copy.
        void reply.header('cache-control', 'no-store');
        return account.startTotp(sessionOf(request));
      },
    );

    app.post(
      '/api/account/totp/confirm',
      { schema: { body: ConfirmTotpBody }, config: { permission: 'any' } },
      async (request, reply) => {
        await account.confirmTotp(sessionOf(request), request.body.code, {
          origin: originOf(request),
        });
        return reply.code(204).send();
      },
    );

    app.get(
      '/api/account/sessions',
      { schema: { response: { 200: SessionsResponse } } },
      async (request) => ({ sessions: await account.listSessions(sessionOf(request)) }),
    );

    app.post(
      '/api/account/sessions/revoke-others',
      { schema: { response: { 200: RevokeOthersResponse } }, config: { permission: 'any' } },
      async (request) => ({
        revoked: await account.revokeOtherSessions(sessionOf(request), {
          origin: originOf(request),
        }),
      }),
    );

    done();
  };
}
