import { type ErrorCode } from '@dz/shared';

// What a module throws to refuse a request. The HTTP layer turns the code into the status and
// the standard error body; anything else that is thrown becomes a generic 500.
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string = code, options: { details?: unknown } = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = options.details;
  }
}
