import type { StartStep } from '@dz/shared';

export const STEP_LABELS: Record<StartStep, string> = {
  init: 'Iniciando',
  update: 'Atualizando',
  loadWorld: 'Carregando o mundo',
  ready: 'Pronto',
};

export function formatStepDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
}
