// How the API leaves a request for a manual backup (ADR-0016). It never runs anything: the server
// picks the request up and starts the backup script itself.
export interface BackupTrigger {
  // Leaves the request. Does nothing when one is already waiting (the caller decides what that
  // means). Throws WRITES_BLOCKED or FILE_WRITE_FAILED.
  request(): Promise<void>;
  // Since when a request waits for the server to pick it up; null when none does.
  pending(): Promise<Date | null>;
  // Removes a request nobody picked up in time, so it cannot start a backup hours later.
  cancelStale(): Promise<void>;
}
