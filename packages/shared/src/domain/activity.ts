import { z } from 'zod';

// Stable English names in the `<area>.<action>` format; the web app builds the pt-BR text from the
// type and the details. Each task that starts to record something appends its own type here.
export const ACTIVITY_ACTIONS = [
  'auth.login',
  'auth.login_failed',
  'auth.password_confirm_failed',
  'auth.locked',
  'auth.logout',
  'auth.first_access_completed',
  'auth.password_changed',
  'auth.totp_changed',
  'auth.sessions_revoked',
  'auth.permission_denied',
  'server.start',
  'server.stop',
  'server.restart',
  'server.unexpected_stop',
  'server.unexpected_restart',
  'server.external_start',
  'server.changed_outside',
  'server.start_failed',
  'server.started_late',
  'mod.install',
  'mod.remove',
  'mod.load_failed',
  'changes.created',
  'changes.applied',
  'changes.discarded',
  'changes.replaced',
  'changes.undone',
  'changes.outside_edit',
  'backup.lock_recovered',
  'backup.failed',
  'backup.requested',
  'backup.request_succeeded',
  'backup.request_failed',
  'backup.request_expired',
  'alert.acknowledged',
  'user.created',
  'user.reset',
  'user.role_changed',
  'autoshutdown.changed',
  'autoshutdown.suspended',
  'autoshutdown.resumed',
] as const;

export const ActivityAction = z.enum(ACTIVITY_ACTIONS);
export type ActivityAction = z.infer<typeof ActivityAction>;

// How long the IP of an action is kept. The API wipes it after this and the interface says it, so
// the promise and the cleanup read the same number.
export const IP_RETENTION_DAYS = 90;

export const ACTIVITY_DETAILS_MAX_BYTES = 4096;

const encoder = new TextEncoder();

// A small JSON object: ids, mod names, changed keys and reasons. Never a password, code, secret,
// token or game file content. Past the limit it is a sign that something too big was passed.
export const ActivityDetails = z
  .record(z.string(), z.json())
  .refine(
    (details) => encoder.encode(JSON.stringify(details)).length <= ACTIVITY_DETAILS_MAX_BYTES,
    {
      message: `details must have at most ${ACTIVITY_DETAILS_MAX_BYTES} bytes once serialized`,
    },
  );
export type ActivityDetails = z.infer<typeof ActivityDetails>;
