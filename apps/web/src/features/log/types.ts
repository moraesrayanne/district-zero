import type { ServerLogLevel } from '@dz/shared';

export type LogLevel = ServerLogLevel;

// The filter of the screen: "Tudo", "Avisos" (warnings and errors) and "Erros".
export type LogFilter = 'all' | 'warn' | 'error';

// A line as the screen keeps it: the contract plus `key`, a number that only grows while the
// screen is open (the `id` of the API starts over at each connection).
export interface LogLine {
  key: number;
  at: string;
  level: LogLevel;
  text: string;
}

// `connecting`: the first connection. `reconnecting`: it dropped, the lines stay and the browser
// tries again. `limit`: the API refused another stream (there is a log open elsewhere).
export type LogConnection = 'connecting' | 'online' | 'reconnecting' | 'limit';
