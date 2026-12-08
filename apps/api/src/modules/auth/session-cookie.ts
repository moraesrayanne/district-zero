import { type FastifyReply, type FastifyRequest } from 'fastify';
import { type IssuedSession } from './sessions';

// The `__Host-` prefix makes the browser refuse the cookie unless it is Secure, has Path=/ and no
// Domain, so another subdomain cannot set or overwrite it.
export const SESSION_COOKIE = '__Host-dz_session';

const OPTIONS = { path: '/', secure: true, httpOnly: true, sameSite: 'strict' } as const;

export function setSessionCookie(reply: FastifyReply, { token, maxAgeSeconds }: IssuedSession) {
  reply.setCookie(SESSION_COOKIE, token, { ...OPTIONS, maxAge: maxAgeSeconds });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, OPTIONS);
}

export const readSessionToken = (request: FastifyRequest): string | undefined =>
  request.cookies[SESSION_COOKIE] || undefined;
