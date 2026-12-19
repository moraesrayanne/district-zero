export interface UserLogEvent {
  kind: 'joined' | 'left';
  // The SteamID of the line. It pairs a join with a leave and never leaves the API.
  key: string;
  name: string;
  // UTC: the game container runs in UTC (checked on the sample of 2026-12-05).
  at: Date;
}

export interface ParsedUserLog {
  events: UserLogEvent[];
  // Lines that looked like something to read and could not be: the caller logs the count.
  ignored: number;
}

export interface OnlineEntry {
  name: string;
  since: Date;
}

export type OnlineMap = ReadonlyMap<string, OnlineEntry>;
