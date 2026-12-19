import type { ServerStatus } from '@dz/shared';

// The wording of each state, from the glossary of the design (DZ Painel, Design System).
export const STATUS_LABELS: Record<ServerStatus, string> = {
  off: 'Desligado',
  updating: 'Atualizando jogo e mods',
  starting: 'Ligando',
  on: 'Ligado',
  stopping: 'Desligando',
  failed: 'Falhou ao ligar',
  problem: 'Com problema',
  offline: 'Sem comunicação',
};
