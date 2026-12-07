import { ERROR_CODES } from '@dz/shared';
import { describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  applyFieldErrors,
  CLIENT_ERROR_CODES,
  ERROR_MESSAGES,
  isApiError,
  issueMessage,
} from './errors';

describe('ERROR_MESSAGES', () => {
  it.each([...ERROR_CODES, ...CLIENT_ERROR_CODES])('translates %s', (code) => {
    expect(ERROR_MESSAGES[code]).toMatch(/\S/);
  });
});

describe('ApiError.fromResponseBody', () => {
  it('uses the code, the details and the pt-BR text, never the API message', () => {
    const error = ApiError.fromResponseBody(409, {
      code: 'CONFLICT',
      message: 'Name already taken',
      details: { field: 'name' },
    });

    expect(error).toMatchObject({ status: 409, code: 'CONFLICT', details: { field: 'name' } });
    expect(error.message).toBe(ERROR_MESSAGES.CONFLICT);
    expect(error.message).not.toContain('Name already taken');
  });

  it.each([undefined, '<html>Bad gateway</html>', { code: 'UNKNOWN', message: 'x' }, null])(
    'falls back to SERVICE_UNAVAILABLE for %j',
    (body) => {
      const error = ApiError.fromResponseBody(502, body);

      expect(error).toMatchObject({ status: 502, code: 'SERVICE_UNAVAILABLE' });
      expect(isApiError(error)).toBe(true);
    },
  );
});

describe('applyFieldErrors', () => {
  const validation = new ApiError(400, 'VALIDATION_ERROR', [
    { path: 'password', issue: 'too_small' },
    { path: 'user.name', issue: 'something_new' },
  ]);

  it('sets one error per field with a pt-BR message', () => {
    const form = { setError: vi.fn() };

    expect(applyFieldErrors(form, validation)).toBe(2);
    expect(form.setError).toHaveBeenNthCalledWith(1, 'password', {
      type: 'too_small',
      message: issueMessage('too_small'),
    });
    expect(form.setError).toHaveBeenNthCalledWith(2, 'user.name', {
      type: 'something_new',
      message: 'Valor inválido.',
    });
  });

  it.each([
    new ApiError(401, 'UNAUTHORIZED'),
    new ApiError(400, 'VALIDATION_ERROR', 'not a list'),
    new Error('boom'),
  ])('does nothing for %j', (error) => {
    const form = { setError: vi.fn() };

    expect(applyFieldErrors(form, error)).toBe(0);
    expect(form.setError).not.toHaveBeenCalled();
  });
});
