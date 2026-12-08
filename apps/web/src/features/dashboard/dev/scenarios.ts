import { createSampleSnapshot, samplePending, samplePlayers, sampleTime } from '../mock/data';
import type { DashboardSnapshot } from '../types';

// Development only. Each scenario is a state of the prancha "District Zero - Painel" (docs/design),
// so the Painel can be put side by side with the design in any of them.

const FAILURE_LOG = [
  '[20:14:02] Loading mod: ProjectRVInterior42',
  '[20:14:05] Loading map: map_distanciado',
  '[20:14:09] ERROR: Mod "69fordMustangExtra" requires "damnlib" (not loaded)',
  '[20:14:09] Server failed to start. Exit code 1',
];

// The server off for 3 hours, shut down by the idle timer.
function off(overrides: Partial<DashboardSnapshot> = {}): DashboardSnapshot {
  return createSampleSnapshot({
    status: 'off',
    startedAt: null,
    stoppedAt: sampleTime(17, 40),
    stopReason: 'idle',
    players: [],
    autoShutdown: { enabled: true, minutes: 30, remainingMin: null, countdownStartedAt: null },
    ...overrides,
  });
}

export interface Scenario {
  id: string;
  label: string;
  // The id in the prancha, so the two can be matched.
  design: string;
  snapshot: () => DashboardSnapshot;
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'default',
    label: 'Ligado, 2 jogadores, mudança da Ray',
    design: 'padrão',
    snapshot: () => createSampleSnapshot(),
  },
  {
    id: 'loading',
    label: 'Carregando (esqueleto)',
    design: 'E1',
    snapshot: () => createSampleSnapshot(),
  },
  {
    id: 'off-ray',
    label: 'Desligado, mudança gravada da Ray',
    design: 'Fa',
    snapshot: () => off({ pending: samplePending('ray') }),
  },
  {
    id: 'off-both',
    label: 'Desligado, mudanças gravadas de Ray e Jack',
    design: 'E2',
    snapshot: () => off({ pending: samplePending('both') }),
  },
  {
    id: 'updating',
    label: 'Atualizando jogo e mods',
    design: 'E3',
    snapshot: () =>
      off({
        status: 'updating',
        step: 'update',
        stepDurations: { init: 12_000 },
        pending: samplePending('jack'),
      }),
  },
  {
    id: 'starting',
    label: 'Ligando, carregando o mundo',
    design: 'E4',
    snapshot: () =>
      off({
        status: 'starting',
        step: 'loadWorld',
        stepDurations: { init: 12_000, update: 64_000 },
        pending: [],
      }),
  },
  {
    id: 'on-empty',
    label: 'Ligado sem jogadores, contagem do desligamento',
    design: 'E5',
    snapshot: () => createSampleSnapshot({ players: [], pending: [] }),
  },
  {
    id: 'failed',
    label: 'Falhou ao ligar, com o log',
    design: 'E6',
    snapshot: () =>
      off({
        status: 'failed',
        failure: { at: sampleTime(20, 14), step: 'loadWorld' },
        recentLog: FAILURE_LOG,
        pending: samplePending('jack'),
      }),
  },
  {
    id: 'problem',
    label: 'Com problema',
    design: 'E7',
    snapshot: () =>
      createSampleSnapshot({
        status: 'problem',
        unresponsiveSince: sampleTime(20, 38),
        recentLog: FAILURE_LOG,
        pending: [],
      }),
  },
  {
    id: 'offline',
    label: 'Sem comunicação com o servidor',
    design: 'E8',
    snapshot: () =>
      createSampleSnapshot({ status: 'offline', resumeStatus: 'on', players: [], pending: [] }),
  },
  {
    id: 'backup-failed',
    label: 'Backup de hoje falhou',
    design: 'E9',
    snapshot: () =>
      off({
        pending: [],
        backup: {
          running: false,
          failure: {
            at: sampleTime(3, 0),
            reason: 'Disco cheio',
            detail: 'faltaram 2,1 GB para concluir',
            lastValidAt: sampleTime(3, 0, 4),
          },
        },
      }),
  },
  {
    id: 'backup-running',
    label: 'Backup em andamento',
    design: 'E10',
    snapshot: () =>
      createSampleSnapshot({
        players: [],
        pending: [],
        backup: { running: true, failure: null },
      }),
  },
  {
    id: 'external',
    label: 'Ligado por fora, com mudanças pendentes',
    design: 'E11',
    snapshot: () => createSampleSnapshot({ players: samplePlayers(1), externalStart: true }),
  },
  {
    id: 'stop-players',
    label: 'Ligado, 2 jogadores, sem mudanças (desligar)',
    design: 'Fd',
    snapshot: () => createSampleSnapshot({ pending: [] }),
  },
  {
    id: 'two-admins',
    label: 'Jack reinicia, com mudança da Ray',
    design: 'Fe',
    snapshot: () =>
      createSampleSnapshot({
        players: samplePlayers(1),
        pending: samplePending('both', 'Jack'),
      }),
  },
  {
    id: 'stopping',
    label: 'Desligando',
    design: 'estado',
    snapshot: () => createSampleSnapshot({ status: 'stopping', pending: [] }),
  },
];
