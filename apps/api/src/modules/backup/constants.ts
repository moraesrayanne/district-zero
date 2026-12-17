export const BACKUP_TIME_ZONE = 'America/Sao_Paulo';
// The cron of the script on the VPS (PRD 7.5): 03:00 in Brasilia.
export const BACKUP_HOUR = 3;
// How long after the hour a backup that did not start is called missed. The script may wait up to
// 30 minutes for the lock, then the upload takes minutes.
export const BACKUP_TOLERANCE_MS = 2 * 60 * 60 * 1000;
// A backup counts as recent for removing mods when its last success is at most this old.
export const RECENT_BACKUP_MS = 26 * 60 * 60 * 1000;
// A `running` file without the lock of the backup may be the script still waiting for the lock
// (up to 30 minutes, docs/runbook/backup-integration.md); past this it was interrupted.
export const LOCK_WAIT_GRACE_MS = 35 * 60 * 1000;
export const RESULT_FILE_NAME = 'backup-result.json';
export const MAX_RESULT_FILE_BYTES = 4 * 1024;
// 90 days of one line a day are a few KB: this is only a guard against a file that went wrong.
export const HISTORY_FILE_NAME = 'backup-history.jsonl';
export const MAX_HISTORY_FILE_BYTES = 256 * 1024;
export const POLL_INTERVAL_MS = 30_000;
// A date this far ahead of the clock of the API is reported (the clock of the VPS may be wrong).
export const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;
// "Criar backup agora" (BKP-03, ADR-0016): the last request is kept here and the minimum time
// between two requests can be changed in the same table (minutes; default one hour).
export const LAST_REQUEST_KEY = 'backup.lastRequest';
export const MIN_INTERVAL_KEY = 'backup.requestMinIntervalMinutes';
export const DEFAULT_MIN_INTERVAL_MS = 60 * 60 * 1000;
