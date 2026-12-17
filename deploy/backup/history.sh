# shellcheck shell=bash
# The history of the backup runs (docs/runbook/backup-integration.md, "Histórico das execuções").
# Meant to be sourced by the backup script of the VPS, which is not in this repository. Every
# value that goes into a line is checked here, so nothing the restic prints can reach the file.
#
# No `set -e` in here: the caller decides what a failure means. A failed function returns 1 and
# the caller only logs a warning, because the history never changes the result of the backup.

DZ_HISTORY_REASONS=" lock_timeout db_copy_failed restic_failed restic_incomplete unknown "
DZ_HISTORY_MAX_LINE=1024

dz_history_is_instant() {
  [[ $1 =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]
}

# dz_history_cutoff DAYS: the instant (UTC) DAYS days before now. DZ_HISTORY_NOW (epoch seconds)
# replaces the clock in tests.
dz_history_cutoff() {
  local days=$1 now=${DZ_HISTORY_NOW:-}
  [[ $days =~ ^[0-9]+$ ]] || return 1
  [[ -n $now ]] || now=$(date +%s)
  date -u -d "@$((now - days * 86400))" +%Y-%m-%dT%H:%M:%SZ
}

# Reads the output of `restic backup --json` on stdin and prints the number of bytes the backup
# covered (nothing if the summary is not there).
dz_history_size_from_summary() {
  sed -n 's/.*"total_bytes_processed":\([0-9][0-9]*\).*/\1/p' | tail -n 1
}

# The same, for the short id (8 hexadecimal characters) of the snapshot.
dz_history_snapshot_from_summary() {
  sed -n 's/.*"snapshot_id":"\([0-9a-f]\{8\}\)[0-9a-f]*".*/\1/p' | tail -n 1
}

# dz_history_append FILE success STARTED FINISHED SNAPSHOT SIZE [ORIGIN]
# dz_history_append FILE failure STARTED FINISHED REASON EXIT_CODE [ORIGIN]
# SNAPSHOT, SIZE and EXIT_CODE may be "-" when unknown. One line, one write.
dz_history_append() {
  local file=$1 status=$2 started=$3 finished=$4 a=$5 b=$6 origin=${7:-scheduled}
  local line
  [[ -n $file ]] || return 1
  dz_history_is_instant "$started" && dz_history_is_instant "$finished" || return 1
  line="{\"version\":1,\"status\":\"$status\",\"startedAt\":\"$started\",\"finishedAt\":\"$finished\""
  case $status in
    success)
      if [[ $a =~ ^[0-9a-f]+$ ]]; then line+=",\"snapshotId\":\"$a\""; fi
      if [[ $b =~ ^[0-9]+$ ]]; then line+=",\"sizeBytes\":$b"; fi
      ;;
    failure)
      [[ $DZ_HISTORY_REASONS == *" $a "* ]] || a=unknown
      line+=",\"reason\":\"$a\""
      if [[ $b =~ ^[0-9]+$ ]]; then line+=",\"exitCode\":$b"; fi
      ;;
    *) return 1 ;;
  esac
  case $origin in
    scheduled) ;;
    manual) line+=',"origin":"manual"' ;;
    *) return 1 ;;
  esac
  line+="}"
  ((${#line} < DZ_HISTORY_MAX_LINE)) || return 1
  printf '%s\n' "$line" >>"$file"
}

# Runs awk over the file and swaps the result in with a rename, so a reader never sees half of it.
# dz_history_rewrite FILE AWK_PROGRAM [awk arguments...]
dz_history_rewrite() {
  local file=$1 program=$2 tmp
  shift 2
  [[ -f $file ]] || return 0
  tmp=$(mktemp "$file.XXXXXX") || return 1
  if awk "$@" "$program" "$file" >"$tmp"; then
    chmod 644 "$tmp" && mv "$tmp" "$file"
    return
  fi
  rm -f "$tmp"
  return 1
}

# dz_history_trim FILE CUTOFF: drops the lines that started before CUTOFF. A line that has no
# `startedAt` is kept: what this function does not understand it does not destroy.
dz_history_trim() {
  local file=$1 cutoff=$2
  dz_history_is_instant "$cutoff" || return 1
  dz_history_rewrite "$file" '
    {
      if (match($0, /"startedAt":"[^"]+"/)) {
        started = substr($0, RSTART + 13, RLENGTH - 14)
        if (started < cutoff) next
      }
      print
    }' -v "cutoff=$cutoff"
}

# dz_history_mark_removed FILE < IDS: IDS are the short ids the repository still has, one per line.
# A line whose snapshot is not among them gets `"removed":true`. With no ids at all (the listing
# failed) nothing is touched, so a broken listing can never mark everything as removed.
dz_history_mark_removed() {
  local file=$1 ids
  ids=$(cat)
  [[ -n $ids ]] || return 1
  DZ_HISTORY_IDS=$ids dz_history_rewrite "$file" '
    BEGIN {
      count = split(ENVIRON["DZ_HISTORY_IDS"], list, "\n")
      for (i = 1; i <= count; i++) keep[list[i]] = 1
    }
    {
      if (match($0, /"snapshotId":"[0-9a-f]+"/)) {
        id = substr($0, RSTART + 14, RLENGTH - 15)
        if (!(id in keep) && $0 !~ /"removed":true/) sub(/}$/, ",\"removed\":true}")
      }
      print
    }'
}
