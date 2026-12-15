import type { ServerStatus, StartFailure } from '@dz/shared';

import type { MetricId } from '@/shared/ui/metrics';
import { STEP_LABELS } from '@/shared/ui/stepper';
import { formatDuration, formatRelative, formatTime } from '@/shared/utils/datetime';
import { formatNumber } from '@/shared/utils/number';

import type { DashboardSnapshot, MetricsState } from './types';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const JUST_NOW = 'agora mesmo';

// Why the start failed, as the failed-start panels of the computer and the phone word it.
export function startFailureReason(failure: StartFailure): string {
  if (failure.reason === 'exited') return 'O jogo encerrou durante a inicialização';
  if (failure.reason === 'restart_loop') return 'O jogo reinicia em loop e nunca termina de ligar';
  return `O servidor não terminou de ligar em ${failure.timeoutMinutes ?? 10} minutos`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// A new start counts as "agora mesmo" until a minute has gone by.
function age(from: string | null, now: string): number {
  if (!from) return 0;
  return Math.max(0, new Date(now).getTime() - new Date(from).getTime());
}

// "1 h 02" and "41 min": how long a player has been in the game.
export function formatPlayTime(joinedAt: string, now: string): string {
  const elapsed = age(joinedAt, now);
  if (elapsed < HOUR_MS) return `${Math.max(1, Math.floor(elapsed / MINUTE_MS))} min`;
  const hours = Math.floor(elapsed / HOUR_MS);
  const minutes = Math.floor((elapsed % HOUR_MS) / MINUTE_MS);
  return `${hours} h ${String(minutes).padStart(2, '0')}`;
}

export function formatUptime(startedAt: string | null, now: string): string {
  const elapsed = age(startedAt, now);
  return elapsed < MINUTE_MS ? JUST_NOW : formatDuration(elapsed);
}

// "cerca de 2 h" when only the start of the container is known.
function uptimeOf(snapshot: DashboardSnapshot): string {
  const uptime = formatUptime(snapshot.startedAt, snapshot.now);
  if (uptime === JUST_NOW || !snapshot.startedApprox) return uptime;
  return `cerca de ${uptime}`;
}

const SAO_PAULO_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function dayParts(iso: string): { day: string; month: number; key: string } {
  const key = SAO_PAULO_DAY.format(new Date(iso));
  const [, month = '1', day = '1'] = key.split('-');
  return { day, month: Number(month), key };
}

// "05 dez".
export function formatShortDay(iso: string): string {
  const { day, month } = dayParts(iso);
  return `${day} ${MONTHS[month - 1] ?? ''}`;
}

// "05 dez, 03:00".
export function formatShortDayTime(iso: string): string {
  return `${formatShortDay(iso)}, ${formatTime(iso)}`;
}

// "hoje, 17:40", "ontem, 17:40" or "04 dez, 17:40".
export function formatDayAndTime(iso: string, now: string): string {
  const today = dayParts(now).key;
  const day = dayParts(iso).key;
  const time = formatTime(iso);
  if (day === today) return `hoje, ${time}`;
  const yesterday = dayParts(new Date(new Date(now).getTime() - 24 * HOUR_MS).toISOString()).key;
  if (day === yesterday) return `ontem, ${time}`;
  return `${formatShortDay(iso)}, ${time}`;
}

// The states the Painel draws as "powered on": they have players, uptime and measurements.
export function isLive(status: ServerStatus): boolean {
  return status === 'on' || status === 'problem' || status === 'stopping';
}

export type PanelLayout = 'desktop' | 'mobile';

// The line under the badge. The phone words a few of them shorter (DZ Painel Mobile).
export function statusSubtitle(snapshot: DashboardSnapshot, layout: PanelLayout): string {
  const { status, now } = snapshot;
  const mobile = layout === 'mobile';
  const wait = 'Sem previsão exata. Costuma levar de 2 a 4 min.';

  switch (status) {
    case 'off': {
      if (!snapshot.stoppedAt) return '';
      const relative = formatRelative(snapshot.stoppedAt, new Date(now));
      // The state does not tell why it stopped; only a stop the dashboard knows has a reason.
      if (snapshot.stopReason === null) return relative;
      const reason =
        snapshot.stopReason === 'idle' ? 'desligou por inatividade' : 'desligado pelo painel';
      return `${relative} · ${reason}`;
    }
    case 'updating': {
      if (mobile) return wait;
      const mods =
        snapshot.modDownloads > 0
          ? `${snapshot.modDownloads} ${snapshot.modDownloads > 1 ? 'mods novos' : 'mod novo'} e a `
          : 'a ';
      return `Baixando ${mods}versão ${snapshot.newVersion ?? snapshot.gameVersion}`;
    }
    case 'starting':
      return wait;
    case 'on': {
      if (mobile) return 'Pronto para jogar';
      const uptime = uptimeOf(snapshot);
      return uptime === JUST_NOW ? uptime : `há ${uptime}`;
    }
    case 'stopping':
      return 'Salvando o mundo e desconectando jogadores';
    case 'failed': {
      const at = snapshot.failure ? formatTime(snapshot.failure.at) : '';
      if (mobile) return `às ${at}. Veja o log no computador.`;
      const step = snapshot.failure ? STEP_LABELS[snapshot.failure.step] : '';
      return `às ${at}, na etapa ${step}`;
    }
    case 'problem': {
      const since = formatDuration(age(snapshot.unresponsiveSince, now));
      return `Ligado, mas sem responder aos jogadores há ${since}`;
    }
    case 'offline':
      return `Estado desconhecido · última resposta às ${formatTime(snapshot.lastResponseAt)}`;
  }
}

export function timeSummary(snapshot: DashboardSnapshot): { label: string; value: string } {
  if (isLive(snapshot.status)) {
    return { label: 'Tempo ligado', value: uptimeOf(snapshot) };
  }
  return {
    label: 'Última vez ligado',
    value: snapshot.lastOnAt ? formatDayAndTime(snapshot.lastOnAt, snapshot.now) : '—',
  };
}

export interface MetricView {
  id: MetricId;
  value: string;
  unit: string;
  caption: string;
  sparkline: number[];
}

// "5,2 / 8 GB", "1,4 MB/s": the numbers as the cards print them.
export function metricViews(metrics: MetricsState): MetricView[] {
  const { cpu, memory, disk, network } = metrics;
  const share = (used: number, total: number) => `${Math.round((used / total) * 100)}%`;

  return [
    {
      id: 'cpu',
      value: formatNumber(cpu.percent, 0),
      unit: '%',
      caption: `${cpu.cores} núcleos`,
      sparkline: metrics.sparklines.cpu,
    },
    {
      id: 'mem',
      value: formatNumber(memory.usedGb),
      unit: ` / ${formatNumber(memory.totalGb)} GB`,
      caption: share(memory.usedGb, memory.totalGb),
      sparkline: metrics.sparklines.mem,
    },
    {
      id: 'disk',
      value: formatNumber(disk.usedGb),
      unit: ` / ${formatNumber(disk.totalGb)} GB`,
      caption: share(disk.usedGb, disk.totalGb),
      sparkline: metrics.sparklines.disk,
    },
    {
      id: 'net',
      value: formatNumber(network.upMBps + network.downMBps),
      unit: ' MB/s',
      caption: `↑${formatNumber(network.upMBps)} ↓${formatNumber(network.downMBps)}`,
      sparkline: metrics.sparklines.net,
    },
  ];
}
