import { z } from 'zod';
import { Author } from './author';

// The alerts at the top of the Painel (PRD 6.2.4). "Nova versão do jogo" joins after the spike of
// #105. The automatic shutdown is not one of them: its countdown is in the card of the Painel.
export const ALERT_KINDS = [
  'backup.failed',
  'changes.unapplied',
  'changes.pending',
  'backup.running',
  'game.update_available',
] as const;
export const AlertKind = z.enum(ALERT_KINDS);
export type AlertKind = z.infer<typeof AlertKind>;

// The names of the tones of the Banner of the Specs, so the screen needs no map between the two.
export const ALERT_SEVERITIES = ['danger', 'pending', 'neutral'] as const;
export const AlertSeverity = z.enum(ALERT_SEVERITIES);
export type AlertSeverity = z.infer<typeof AlertSeverity>;

export const ALERT_SEVERITY_OF: Record<AlertKind, AlertSeverity> = {
  'backup.failed': 'danger',
  'changes.unapplied': 'pending',
  'changes.pending': 'pending',
  'backup.running': 'neutral',
  'game.update_available': 'neutral',
};

// The order of the list: the most severe first, and a fixed order inside the same level.
export const ALERT_ORDER: readonly AlertKind[] = ALERT_KINDS;

export const ALERT_ID_MAX_LENGTH = 100;

// The key of an occurrence: `run:<instant>`, `missed:<date>`, `invalid:<instant>` or `no_result`
// for the backup; the name of the kind for the others.
export const AlertId = z
  .string()
  .min(1)
  .max(ALERT_ID_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_.:+-]+$/);
export type AlertId = z.infer<typeof AlertId>;

const IsoUtc = z.iso.datetime();

// Only codes and dates: no IP, path or output of a command.
export const BackupFailedAlert = z.strictObject({
  kind: z.literal('backup.failed'),
  id: AlertId,
  data: z.strictObject({
    // When the run began, or the date of the window that went by without one. null: there is no
    // result file to say it.
    at: IsoUtc.nullable(),
    // `missed`, `interrupted`, `invalid_result`, `no_result` or the code the script wrote.
    reason: z.string().min(1).max(40),
    lastSuccessAt: IsoUtc.nullable(),
  }),
});

export const BackupRunningAlert = z.strictObject({
  kind: z.literal('backup.running'),
  id: AlertId,
  data: z.strictObject({ since: IsoUtc.nullable() }),
});

// Only the summary: each change, with its "Descartar", comes from the API of the pending changes.
export const ChangesPendingAlert = z.strictObject({
  kind: z.literal('changes.pending'),
  id: AlertId,
  data: z.strictObject({
    count: z.number().int().positive(),
    authors: z.array(Author),
  }),
});

// The server was started outside the dashboard while changes waited: they are not in effect.
export const ChangesUnappliedAlert = z.strictObject({
  kind: z.literal('changes.unapplied'),
  id: AlertId,
  data: z.strictObject({ count: z.number().int().positive() }),
});

// A build of the game on Steam other than the installed one (ADR-0014). It is downloaded on the
// next start, and it takes no "Marcar como visto".
export const GameUpdateAvailableAlert = z.strictObject({
  kind: z.literal('game.update_available'),
  id: AlertId,
  data: z.strictObject({
    // `public` when the installed game follows no beta branch.
    branch: z.string().min(1).max(60),
    installedBuildId: z.string().min(1).max(20),
    latestBuildId: z.string().min(1).max(20),
  }),
});

export const Alert = z.discriminatedUnion('kind', [
  BackupFailedAlert,
  ChangesUnappliedAlert,
  ChangesPendingAlert,
  BackupRunningAlert,
  GameUpdateAvailableAlert,
]);
export type Alert = z.infer<typeof Alert>;
