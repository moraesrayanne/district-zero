import { type ServerLogLevel } from '@dz/shared';
import { type LogStream } from './types';

// The prefix of a line of the game (`[05-12-26 18:43:28.999] ERROR: ...`) or of Java's own log
// (`WARNING: ...`, `SEVERE: ...`). `LOG  :` has two spaces, `WARN :` one.
const PREFIX = /^(?:\[[^\]]{1,40}\] )?(LOG|INFO|WARN|WARNING|ERROR|SEVERE) {0,2}:/;

// What a line of the log is worth on the screen. The prefix decides; a line without one is `info`,
// except on stderr, where a program writes its complaints (the JVM and SteamCMD), so it is `warn`.
export function logLevelOf(text: string, stream: LogStream): ServerLogLevel {
  const prefix = PREFIX.exec(text)?.[1];
  if (prefix === 'ERROR' || prefix === 'SEVERE') return 'error';
  if (prefix === 'WARN' || prefix === 'WARNING') return 'warn';
  if (prefix !== undefined) return 'info';
  return stream === 'stderr' ? 'warn' : 'info';
}
