import { ErrorResponse, ValidationIssue, type ErrorCode } from '@dz/shared';
import { z } from 'zod';

// The API never sends these: the client creates them when there is no ErrorResponse to read.
export const CLIENT_ERROR_CODES = ['NETWORK_ERROR', 'SERVICE_UNAVAILABLE'] as const;
export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[number];

export type ApiErrorCode = ErrorCode | ClientErrorCode;

// A new code in @dz/shared without a line here fails the typecheck.
export const ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  VALIDATION_ERROR: 'Alguns dados estão inválidos. Confira os campos e tente de novo.',
  NOT_FOUND: 'Não encontramos o que você procurou.',
  UNAUTHORIZED: 'Seu acesso expirou. Entre de novo.',
  FORBIDDEN: 'Você não tem permissão para fazer isso.',
  CONFLICT: 'Isso entra em conflito com o estado atual. Atualize a página e tente de novo.',
  RATE_LIMITED: 'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.',
  PAYLOAD_TOO_LARGE: 'O envio é grande demais.',
  UNSUPPORTED_MEDIA_TYPE: 'O formato do envio não é aceito.',
  WRITES_BLOCKED: 'As alterações estão bloqueadas no momento. Tente de novo mais tarde.',
  CONTROLLER_UNAVAILABLE:
    'Não conseguimos falar com o servidor do jogo. Tente de novo em instantes.',
  INTERNAL_ERROR: 'Algo deu errado do nosso lado. Tente de novo em instantes.',
  NETWORK_ERROR: 'Sem conexão com o painel. Confira sua internet e tente de novo.',
  SERVICE_UNAVAILABLE: 'O painel está fora do ar no momento. Tente de novo em instantes.',
};

// Never carries the request body (it may hold a password) nor the message the API sent.
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;

  constructor(status: number, code: ApiErrorCode, details?: unknown) {
    super(ERROR_MESSAGES[code]);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static fromResponseBody(status: number, body: unknown): ApiError {
    const parsed = ErrorResponse.safeParse(body);
    if (!parsed.success) return new ApiError(status, 'SERVICE_UNAVAILABLE');
    return new ApiError(status, parsed.data.code, parsed.data.details);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function validationIssues(error: ApiError): ValidationIssue[] {
  if (error.code !== 'VALIDATION_ERROR') return [];
  const parsed = z.array(ValidationIssue).safeParse(error.details);
  return parsed.success ? parsed.data : [];
}

// Keywords come from the API's schema validator; any other one gets the generic text.
const ISSUE_MESSAGES: Record<string, string> = {
  required: 'Campo obrigatório.',
  invalid_type: 'Valor inválido.',
  too_small: 'Valor curto ou pequeno demais.',
  too_big: 'Valor longo ou grande demais.',
  invalid_format: 'Formato inválido.',
  malformed: 'Dados malformados.',
};
const GENERIC_ISSUE_MESSAGE = 'Valor inválido.';

export function issueMessage(issue: string): string {
  return ISSUE_MESSAGES[issue] ?? GENERIC_ISSUE_MESSAGE;
}

// The part of React Hook Form's `useForm` result that applyFieldErrors uses.
export interface FieldErrorTarget {
  setError(name: string, error: { type: string; message: string }): void;
}

// Returns how many fields got a message, so the caller can fall back to a toast when none did.
export function applyFieldErrors(form: FieldErrorTarget, error: unknown): number {
  if (!isApiError(error)) return 0;
  const issues = validationIssues(error);
  for (const { path, issue } of issues) {
    form.setError(path, { type: issue, message: issueMessage(issue) });
  }
  return issues.length;
}
