// How long a join and a leave of a player are kept. The API deletes them after this and the screen
// says it, so the promise and the cleanup read the same number. Same term as the IP of the activity.
export const PLAYER_HISTORY_RETENTION_DAYS = 90;
