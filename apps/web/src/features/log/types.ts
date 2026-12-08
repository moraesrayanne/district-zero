// The shape of what the Log screen shows. It lives here until the log API (E13) exists; then it
// moves to @dz/shared as a Zod schema and the sample repository keeps returning it.

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

// The filter of the screen: "Tudo", "Avisos" (warnings and errors) and "Erros".
export type LogFilter = 'all' | 'warn' | 'error';

export interface LogLine {
  id: string;
  // "20:14:01"
  time: string;
  level: LogLevel;
  message: string;
}
