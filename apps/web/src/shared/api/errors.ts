import {
  AUTO_SHUTDOWN_MAX_MINUTES,
  AUTO_SHUTDOWN_MIN_MINUTES,
  AUTO_SHUTDOWN_STEP_MINUTES,
  AccountLockedDetails,
  ErrorResponse,
  ValidationIssue,
  type ErrorCode,
} from '@dz/shared';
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
  PERMISSION_DENIED: 'Seu perfil não permite fazer isso.',
  CONFLICT: 'Isso entra em conflito com o estado atual. Atualize a página e tente de novo.',
  LOG_STREAMS_LIMIT:
    'O log já está aberto em outras abas ou telas. Feche uma delas e tente de novo.',
  BACKUP_TOO_SOON: 'Um backup foi pedido há pouco. Aguarde alguns minutos para pedir outro.',
  BACKUP_ALREADY_REQUESTED: 'Já há um backup pedido, esperando para começar.',
  RATE_LIMITED: 'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.',
  PAYLOAD_TOO_LARGE: 'O envio é grande demais.',
  UNSUPPORTED_MEDIA_TYPE: 'O formato do envio não é aceito.',
  WRITES_BLOCKED:
    'O painel bloqueou as gravações porque a autoverificação encontrou um problema nos arquivos do jogo. Nada foi alterado.',
  CONTROLLER_UNAVAILABLE:
    'Não conseguimos falar com o servidor do jogo. Tente de novo em instantes.',
  INTERNAL_ERROR: 'Algo deu errado do nosso lado. Tente de novo em instantes.',
  INVALID_CREDENTIALS: 'Usuário ou senha incorretos.',
  INVALID_CODE: 'Código incorreto ou já usado. Confira o aplicativo e tente de novo.',
  TEMPORARY_PASSWORD_EXPIRED:
    'A senha temporária venceu. Peça a quem administra o servidor para gerar outra.',
  PASSWORD_REUSED: 'A senha nova não pode ser igual à atual nem à temporária.',
  INVALID_PASSWORD: 'Senha incorreta.',
  ACCOUNT_LOCKED: 'Muitas tentativas erradas. Tente de novo mais tarde.',
  SESSION_EXPIRED: 'Sua sessão expirou. Entre de novo.',
  FIRST_ACCESS_REQUIRED: 'Termine o primeiro acesso antes de continuar.',
  CSRF_REJECTED: 'A página perdeu a validade. Recarregue e tente de novo.',
  BACKUP_RUNNING:
    'O backup diário está rodando. Aguarde ele terminar para ligar, desligar ou salvar.',
  SERVER_BUSY: 'Outra operação no servidor já está em andamento. Aguarde ela terminar.',
  INVALID_SERVER_STATE: 'O servidor não está num estado que permita isso agora. Atualize a página.',
  PLAYERS_ONLINE: 'Há jogadores no servidor. Confirme para continuar.',
  FILE_CHANGED:
    'O arquivo de configuração do jogo mudou desde a última leitura. Atualize a página e tente de novo.',
  FILE_WRITE_FAILED:
    'Não foi possível gravar o arquivo de configuração do jogo. Nada foi alterado.',
  INI_UNREADABLE: 'Não foi possível ler o arquivo de configuração do jogo. Nada foi alterado.',
  CHANGE_CONFLICT: 'Outra pessoa já tem uma mudança pendente neste item.',
  CHANGE_NOT_PENDING: 'Essa mudança não está mais pendente. Atualize a página.',
  NOTHING_TO_UNDO: 'Não há mudanças aplicadas no último ciclo para desfazer.',
  MOD_ALREADY_INSTALLED: 'Esse mod já está instalado ou tem uma instalação esperando.',
  MISSING_DEPENDENCIES:
    'Faltam itens que esse mod exige. Instale-os ou confirme que quer seguir assim.',
  MOD_NOT_INSTALLED: 'Esse mod não está instalado no servidor.',
  MOD_PROVIDES_MAP_IN_USE:
    'Esse mod fornece o mapa que o servidor usa, então não pode ser removido. Nada foi alterado.',
  NO_RECENT_BACKUP:
    'Não há um backup recente com sucesso. Resolva o problema do backup antes de remover o mod.',
  MOD_HAS_PENDING_CHANGE:
    'Esse mod já tem uma mudança esperando. Descarte a pendência em vez de criar outra.',
  INSTALLED_MODS_UNAVAILABLE:
    'Não foi possível ler a lista de mods do servidor agora. Confira o arquivo de configuração e tente de novo.',
  STEAM_UNAVAILABLE: 'Não foi possível falar com a Steam agora. Tente de novo daqui a pouco.',
  WORKSHOP_ITEM_NOT_FOUND: 'Esse item não foi encontrado na Workshop do Project Zomboid.',
  PENDING_CHANGES_INVALID:
    'Uma das mudanças pendentes não pode ser aplicada ao arquivo atual. Revise a lista.',
  SERVER_INI_INVALID:
    'O arquivo de configuração do jogo está num formato que impede a troca segura. Nada foi alterado.',
  SERVER_NOT_STOPPED:
    'O servidor ainda está ligado, então nada foi gravado. Desligue-o e tente de novo.',
  AUTO_SHUTDOWN_INVALID: `Use um valor entre ${AUTO_SHUTDOWN_MIN_MINUTES} e ${AUTO_SHUTDOWN_MAX_MINUTES} minutos, de ${AUTO_SHUTDOWN_STEP_MINUTES} em ${AUTO_SHUTDOWN_STEP_MINUTES}.`,
  SETTING_UNKNOWN: 'Essa opção não existe no arquivo do mundo. Atualize a página.',
  SETTING_READ_ONLY: 'Essa opção só pode ser lida: o jogo cuida dela.',
  SETTING_VALUE_INVALID:
    'Algum valor não está dentro do que o jogo aceita. Confira as opções marcadas.',
  SANDBOX_VARS_INVALID:
    'O arquivo de opções do mundo está num formato que impede a troca segura. Nada foi alterado.',
  NETWORK_ERROR: 'Sem conexão com o painel. Confira sua internet e tente de novo.',
  SERVICE_UNAVAILABLE: 'O painel está fora do ar no momento. Tente de novo em instantes.',
};

const LOCKED_TIME = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
});

function messageFor(code: ApiErrorCode, details: unknown): string {
  if (code !== 'ACCOUNT_LOCKED') return ERROR_MESSAGES[code];
  const parsed = AccountLockedDetails.safeParse(details);
  if (!parsed.success) return ERROR_MESSAGES[code];
  return `Muitas tentativas erradas. Tente de novo às ${LOCKED_TIME.format(new Date(parsed.data.lockedUntil))}.`;
}

// Never carries the request body (it may hold a password) nor the message the API sent.
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;

  constructor(status: number, code: ApiErrorCode, details?: unknown) {
    super(messageFor(code, details));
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
