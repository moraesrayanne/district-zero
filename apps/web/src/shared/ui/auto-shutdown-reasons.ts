import type { AutoShutdownSuspendReason } from '@dz/shared';

// Why the automatic shutdown waits ("Em espera"): the subtitle of the card on the computer and the
// short phrase of the line on the phone. One table, so the two never say different things.
export const AUTO_SHUTDOWN_REASON_TEXT: Record<
  AutoShutdownSuspendReason,
  { sub: string; line: string }
> = {
  players_unknown: {
    sub: 'Não foi possível confirmar quem está jogando.',
    line: 'sem confirmar os jogadores',
  },
  server_problem: { sub: 'O servidor está com problema.', line: 'servidor com problema' },
  controller_unreachable: {
    sub: 'Sem contato com o servidor.',
    line: 'sem contato com o servidor',
  },
  writes_blocked: { sub: 'As gravações estão bloqueadas.', line: 'gravações bloqueadas' },
  operation_running: { sub: 'Há uma operação em andamento.', line: 'operação em andamento' },
  backup_running: { sub: 'Backup em andamento.', line: 'backup em andamento' },
  backup_window: {
    sub: 'Janela do backup diário. Volta a contar quando terminar.',
    line: 'janela do backup',
  },
};
