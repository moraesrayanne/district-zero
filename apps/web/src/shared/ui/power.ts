import type { ServerStatus } from '@dz/shared';

export type BlockedReason = 'backup' | 'offline' | 'transition' | 'operation';

const BLOCKED_TEXT = {
  backup: 'Backup em andamento, tente de novo em instantes.',
  offline: 'Sem comunicação com o servidor.',
} as const;

export function blockedText(reason: BlockedReason, status: ServerStatus, message?: string): string {
  // The screen knows who is doing what ("Ana está desligando o servidor").
  if (message !== undefined) return message;
  if (reason === 'operation') return 'Outra operação está em andamento.';
  if (reason === 'transition') {
    return status === 'stopping' ? 'Desligando…' : 'Aguarde terminar de ligar.';
  }
  return BLOCKED_TEXT[reason];
}

// A server that is on (or answering badly) can be restarted and stopped; one that is off or
// failed can be started. Anything else, or a blocked screen, offers nothing.
export function availableActions(status: ServerStatus, blocked: boolean) {
  return {
    start: !blocked && (status === 'off' || status === 'failed'),
    run: !blocked && (status === 'on' || status === 'problem'),
  };
}
