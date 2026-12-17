import type { BackupRunReason } from '@dz/shared';

// Why a run failed, in lower case to follow "Falhou · " in the table. The script only tells the
// kinds of the runbook (docs/runbook/backup-integration.md); the rest are found by the API.
export const REASON_TEXT: Record<BackupRunReason, string> = {
  lock_timeout: 'o servidor ficou ocupado por mais de 30 minutos',
  db_copy_failed: 'não foi possível copiar o banco de dados do jogo',
  restic_failed: 'o envio da cópia falhou',
  restic_incomplete: 'a cópia ficou incompleta',
  interrupted: 'o backup foi interrompido',
  invalid_result: 'não foi possível ler o resultado do backup',
  missed: 'o backup não começou no horário',
  unknown: 'motivo desconhecido',
};
