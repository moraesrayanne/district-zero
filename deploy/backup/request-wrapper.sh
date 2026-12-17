#!/usr/bin/env bash
# Prototype of the wrapper that turns the "Criar backup agora" request into a backup run
# (docs/adr/0016-manual-backup-request.md). A systemd path unit starts it when the request file
# exists. Nothing in the file is ever read: its existence is the request, and the command to run is
# fixed by the unit through DZ_BACKUP_CMD.
set -u

RUN_DIR=${DZ_RUN_DIR:?DZ_RUN_DIR is required}
BACKUP_CMD=${DZ_BACKUP_CMD:?DZ_BACKUP_CMD is required}
MAX_AGE=${DZ_REQUEST_MAX_AGE:-600}
MIN_GAP=${DZ_REQUEST_MIN_GAP:-300}
NOW=${DZ_REQUEST_NOW:-$(date +%s)}

REQUEST=$RUN_DIR/backup-request
REJECTED=$RUN_DIR/backup-request.rejected
STAMP=$RUN_DIR/backup-request.last

log() {
  printf '%s backup-request: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" >&2
}

[[ -e $REQUEST || -L $REQUEST ]] || exit 0

# A link, a folder or anything else that is not a plain file: moved away, not followed, so the
# path unit stops firing and nothing outside run/ is touched.
if [[ -L $REQUEST || ! -f $REQUEST ]]; then
  rm -rf -- "$REJECTED"
  mv -- "$REQUEST" "$REJECTED"
  log "request is not a plain file, moved to backup-request.rejected"
  exit 0
fi

mtime=$(stat -c %Y -- "$REQUEST")
# Consumed before anything else: whatever happens next, one request starts at most one backup.
rm -f -- "$REQUEST"

if ((NOW - mtime > MAX_AGE)); then
  log "request older than ${MAX_AGE}s ignored"
  exit 0
fi

if [[ -f $STAMP ]] && (($(stat -c %Y -- "$STAMP") + MIN_GAP > NOW)); then
  log "last manual backup was less than ${MIN_GAP}s ago, request ignored"
  exit 0
fi
touch -d "@$NOW" -- "$STAMP"

exec "$BACKUP_CMD" --manual
