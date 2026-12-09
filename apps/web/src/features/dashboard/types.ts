import type { Author, ServerOperation, ServerStatus, ServerWrites, StartStep } from '@dz/shared';

import type { HistoryGap } from '@/shared/ui/HistoryChart';
import type { HistoryRange, MetricId } from '@/shared/ui/metrics';

// The shape of what the Painel shows. It lives here until the state API (E5-10, E5-12) exists;
// then it moves to @dz/shared as a Zod schema and the mock repository keeps returning it.

export interface OnlinePlayer {
  name: string;
  // When they joined (ISO). The screen turns it into "1 h 02" or "41 min".
  joinedAt: string;
}

export interface PendingChange {
  id: string;
  author: Author;
  summary: string;
  keys: string[];
  at: string;
  // The change is the signed-in administrator's own (the server knows who is asking).
  mine: boolean;
}

export interface BackupFailure {
  at: string;
  reason: string;
  detail: string;
  lastValidAt: string;
}

export interface AutoShutdownState {
  enabled: boolean;
  minutes: number;
  // Minutes until the idle shutdown, only while the countdown runs.
  remainingMin: number | null;
  countdownStartedAt: string | null;
}

export interface MetricsState {
  cpu: { percent: number; cores: number };
  memory: { usedGb: number; totalGb: number };
  disk: { usedGb: number; totalGb: number };
  network: { upMBps: number; downMBps: number };
  // Percent of the sparkline's height, oldest first.
  sparklines: Record<MetricId, number[]>;
}

export interface StartFailure {
  at: string;
  // The step the start was in when it failed.
  step: StartStep;
}

export interface DashboardSnapshot {
  status: ServerStatus;
  // The step of the start sequence; only meaningful while the status is starting or updating.
  step: StartStep;
  // How long each finished step took, in milliseconds.
  stepDurations: Partial<Record<StartStep, number>>;
  // When the current step began (ISO), so the machine can time it.
  stepStartedAt: string | null;
  // The server clock when this snapshot was taken (ISO); the screen reads "há 3 h" against it.
  now: string;
  gameVersion: string;
  newVersion: string | null;
  // Mods the next start downloads, for the "Atualizando" line.
  modDownloads: number;
  startedAt: string | null;
  // The moment above is the start of the container, not the SERVER STARTED of the log.
  startedApprox: boolean;
  stoppedAt: string | null;
  stopReason: 'idle' | 'manual' | null;
  lastOnAt: string | null;
  // Started outside the dashboard: pending changes are not in effect yet.
  externalStart: boolean;
  failure: StartFailure | null;
  // The last lines the server wrote to its log; the Painel shows them when the start failed or the
  // server has a problem.
  recentLog: string[];
  // "Com problema": on, but not answering.
  unresponsiveSince: string | null;
  // The last time the server answered; shown while the status is "offline".
  lastResponseAt: string | null;
  // Where the status returns to when the contact is back (the Specs: "volta para o último estado").
  resumeStatus: ServerStatus | null;
  // A restart in progress: the stop leads straight into a start.
  restarting: boolean;
  // The operation the dashboard is running (a start, a stop...): the buttons say who is doing it.
  operation: ServerOperation | null;
  // No real server is being controlled (the simulator), and the folders the dashboard may write to
  // that failed the self-check.
  simulated: boolean;
  writes: ServerWrites;
  maxPlayers: number;
  players: OnlinePlayer[];
  // false: the log could not be read, so "nobody online" would be a guess (the list is empty).
  playersConfirmed: boolean;
  pending: PendingChange[];
  backup: { running: boolean; failure: BackupFailure | null };
  autoShutdown: AutoShutdownState;
  metrics: MetricsState;
  mods: { installed: number; downloadOnStart: string | null };
  world: { options: number; changedFromDefault: number };
  lastActivity: { summary: string; at: string };
}

export interface HistorySeries {
  series: number[];
  gaps: HistoryGap[];
}

export interface HistoryQuery {
  metric: MetricId;
  range: HistoryRange;
}

export type AutoShutdownChange = Partial<Pick<AutoShutdownState, 'enabled' | 'minutes'>>;
