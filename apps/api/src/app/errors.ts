import { type ErrorCode, type ErrorResponse, type ValidationIssue } from '@dz/shared';
import { type FastifyReply, type FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from '../core/errors/app-error';
import { requestPath } from './request-logging';

// Exhaustive on purpose: a new code in @dz/shared does not compile until it gets a status here.
const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  AUTO_SHUTDOWN_INVALID: 400,
  SETTING_UNKNOWN: 400,
  SETTING_READ_ONLY: 400,
  SETTING_VALUE_INVALID: 400,
  INVALID_CREDENTIALS: 400,
  INVALID_CODE: 400,
  TEMPORARY_PASSWORD_EXPIRED: 400,
  PASSWORD_REUSED: 400,
  UNAUTHORIZED: 401,
  SESSION_EXPIRED: 401,
  FORBIDDEN: 403,
  PERMISSION_DENIED: 403,
  INVALID_PASSWORD: 403,
  FIRST_ACCESS_REQUIRED: 403,
  CSRF_REJECTED: 403,
  NOT_FOUND: 404,
  WORKSHOP_ITEM_NOT_FOUND: 404,
  CONFLICT: 409,
  BACKUP_RUNNING: 409,
  BACKUP_ALREADY_REQUESTED: 409,
  SERVER_BUSY: 409,
  INVALID_SERVER_STATE: 409,
  PLAYERS_ONLINE: 409,
  FILE_CHANGED: 409,
  CHANGE_CONFLICT: 409,
  SANDBOX_VARS_INVALID: 409,
  MOD_ALREADY_INSTALLED: 409,
  MISSING_DEPENDENCIES: 409,
  MOD_NOT_INSTALLED: 404,
  MOD_PROVIDES_MAP_IN_USE: 409,
  NO_RECENT_BACKUP: 409,
  MOD_HAS_PENDING_CHANGE: 409,
  CHANGE_NOT_PENDING: 409,
  NOTHING_TO_UNDO: 409,
  PENDING_CHANGES_INVALID: 409,
  SERVER_INI_INVALID: 409,
  SERVER_NOT_STOPPED: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  WRITES_BLOCKED: 423,
  ACCOUNT_LOCKED: 423,
  RATE_LIMITED: 429,
  LOG_STREAMS_LIMIT: 429,
  BACKUP_TOO_SOON: 429,
  INTERNAL_ERROR: 500,
  FILE_WRITE_FAILED: 500,
  INI_UNREADABLE: 500,
  STEAM_UNAVAILABLE: 502,
  INSTALLED_MODS_UNAVAILABLE: 503,
  CONTROLLER_UNAVAILABLE: 503,
};

interface HttpError {
  status: number;
  body: ErrorResponse;
}

function httpError(code: ErrorCode, message: string, details?: unknown): HttpError {
  const body: ErrorResponse =
    details === undefined ? { code, message } : { code, message, details };
  return { status: STATUS_BY_CODE[code], body };
}

// The parser and the body limit fail before any route runs, with a status Fastify chose.
function fastifyClientStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return undefined;
  return typeof error.statusCode === 'number' ? error.statusCode : undefined;
}

const MALFORMED_BODY: ValidationIssue[] = [{ path: 'body', issue: 'malformed' }];

// Only the path and the kind of each problem: the received value never goes back, because the
// field may be a password.
function toValidationIssues(
  validation: readonly { instancePath: string; keyword: string }[],
): ValidationIssue[] {
  return validation.map(({ instancePath, keyword }) => ({
    path: instancePath.replace(/^\//, '').replaceAll('/', '.'),
    issue: keyword,
  }));
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof AppError) return httpError(error.code, error.message, error.details);

  if (hasZodFastifySchemaValidationErrors(error)) {
    return httpError(
      'VALIDATION_ERROR',
      'Request validation failed',
      toValidationIssues(error.validation),
    );
  }

  const status = fastifyClientStatus(error);
  if (status === 400)
    return httpError('VALIDATION_ERROR', 'Malformed request body', MALFORMED_BODY);
  if (status === 413) return httpError('PAYLOAD_TOO_LARGE', 'Request body too large');
  if (status === 415)
    return httpError('UNSUPPORTED_MEDIA_TYPE', 'Only application/json is accepted');

  return httpError('INTERNAL_ERROR', 'Internal server error');
}

export function handleError(error: unknown, request: FastifyRequest, reply: FastifyReply) {
  const { status, body } = toHttpError(error);

  // The whole error stays in the log; the client only ever sees the generic body.
  if (status >= 500) request.log.error({ err: error }, 'request failed');

  return reply.status(status).send(body);
}

export function handleNotFound(request: FastifyRequest, reply: FastifyReply) {
  // Fastify's own handler logs this line; the query string stays out of it.
  request.log.info(`Route ${request.method}:${requestPath(request)} not found`);

  const { status, body } = httpError('NOT_FOUND', 'Route not found');
  return reply.status(status).send(body);
}
