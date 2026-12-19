// What the script of the backup or the API wrote as the reason of a failure. A code that is not
// here (a newer script) falls back to `unknown`.
export const BACKUP_FAILURE_REASONS = [
  'lock_timeout',
  'db_copy_failed',
  'restic_failed',
  'restic_incomplete',
  'interrupted',
  'invalid_result',
  'unknown',
  'missed',
  'no_result',
] as const;
export type BackupFailureReason = (typeof BACKUP_FAILURE_REASONS)[number];

interface ReasonText {
  // Inside the sentence of the banner.
  summary: string;
  // What the person can do, in the details.
  detail: string;
}

export const BACKUP_FAILURE_TEXT: Record<BackupFailureReason, ReasonText> = {
  lock_timeout: {
    summary: 'o backup não conseguiu a vez para rodar',
    detail:
      'Uma operação do dashboard segurou a trava durante toda a espera do backup. Confira se alguma operação ficou presa e rode o backup de novo.',
  },
  db_copy_failed: {
    summary: 'a cópia do banco do dashboard falhou',
    detail:
      'Não foi possível copiar o banco do dashboard antes do envio. Veja o log do backup na VPS e confira o espaço em disco.',
  },
  restic_failed: {
    summary: 'o envio ao restic falhou',
    detail:
      'O envio ao repositório do restic não terminou. Confira a conexão com o destino e as credenciais do restic na VPS.',
  },
  restic_incomplete: {
    summary: 'o restic não conseguiu ler alguns arquivos',
    detail:
      'O backup foi enviado, mas ficou incompleto. Veja no log do backup quais arquivos não puderam ser lidos.',
  },
  interrupted: {
    summary: 'a execução foi interrompida no meio',
    detail:
      'O script parou sem registrar o fim. Rode o backup de novo e, se acontecer outra vez, veja o log do backup na VPS.',
  },
  invalid_result: {
    summary: 'o arquivo de resultado não pôde ser lido',
    detail:
      'O arquivo que o script grava ao terminar está ilegível. Veja o log do backup na VPS e rode o backup de novo.',
  },
  unknown: {
    summary: 'o script parou por outro motivo',
    detail: 'O script não disse o motivo. Veja o log do backup na VPS.',
  },
  missed: {
    summary: 'nenhum backup começou na janela das 03:00',
    detail:
      'O backup diário não rodou. Confira se o agendamento (cron) do backup está ativo na VPS.',
  },
  no_result: {
    summary: 'ainda não há resultado de backup',
    detail:
      'O script de backup ainda não gravou o resultado. Se o backup já roda na VPS, confira se ele grava o arquivo de resultado.',
  },
};

export function backupFailureText(code: string): ReasonText {
  const known = (BACKUP_FAILURE_REASONS as readonly string[]).includes(code);
  return BACKUP_FAILURE_TEXT[known ? (code as BackupFailureReason) : 'unknown'];
}
