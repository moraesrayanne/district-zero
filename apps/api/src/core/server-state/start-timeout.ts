// The time limit of a start made by the dashboard (PRD 6.2.3). A fixed period counted from the
// start of the attempt, and not "time without new lines": it is simple to say on the screen.
export const START_TIMEOUT_MIN = 10;
// When the log showed a download of the game or of a mod in the attempt.
export const START_TIMEOUT_WITH_DOWNLOAD_MIN = 30;

export function startTimeoutMinutes(sawDownload: boolean): number {
  return sawDownload ? START_TIMEOUT_WITH_DOWNLOAD_MIN : START_TIMEOUT_MIN;
}

export function startDeadline({
  attemptStartedAt,
  sawDownload,
}: {
  attemptStartedAt: Date;
  sawDownload: boolean;
}): Date {
  return new Date(attemptStartedAt.getTime() + startTimeoutMinutes(sawDownload) * 60_000);
}
