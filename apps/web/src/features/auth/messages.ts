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

// The texts of the first access. The rules of the password come from the shared schema
// (12 to 128 characters); the API alone knows the temporary one, so only it can refuse a reuse.
export const FIRST_ACCESS_TEXT = {
  passwordLength: 'A senha precisa ter de 12 a 128 caracteres.',
  passwordMismatch: 'As senhas não são iguais.',
  qrExpired:
    'Este QR code venceu. Gere um novo e cadastre de novo no app autenticador antes de confirmar.',
  copyFailed: 'Não foi possível copiar. Selecione a chave e copie à mão.',
} as const;

export function passwordErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'RATE_LIMITED') return LOGIN_TEXT.rateLimited;
  if (error instanceof ApiError) return error.message;
  return ERROR_MESSAGES.INTERNAL_ERROR;
}
