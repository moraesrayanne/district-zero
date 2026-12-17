// The request file of ADR-0016: its existence is the request, its content is never read.
export const REQUEST_FILE_NAME = 'backup-request';
export const REQUEST_FILE_CONTENT = 'request=1\n';
export const REQUEST_FILE_MODE = 0o640;
// The same limit the wrapper of the server applies (deploy/backup/request-wrapper.sh).
export const REQUEST_STALE_MS = 10 * 60 * 1000;
