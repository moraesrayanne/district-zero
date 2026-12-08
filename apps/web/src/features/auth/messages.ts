import { ApiError, ERROR_MESSAGES } from '@/shared/api/errors';

// The texts of the login screens. They never say whether the user exists: a wrong user and a
// wrong password get the same answer.
export const LOGIN_TEXT = {
  usernameRequired: 'Digite o usuário.',
  passwordRequired: 'Digite a senha.',
  rateLimited: 'Muitas tentativas deste endereço. Espere um minuto.',
  invalidCode: 'Código inválido. Confira se o horário do celular está certo.',
  codeIncomplete: 'Digite os 6 dígitos do código.',
} as const;

export function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return ERROR_MESSAGES.INTERNAL_ERROR;
  if (error.code === 'RATE_LIMITED') return LOGIN_TEXT.rateLimited;
  return error.message;
}

export function totpErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'INVALID_CODE') return LOGIN_TEXT.invalidCode;
  return loginErrorMessage(error);
}
