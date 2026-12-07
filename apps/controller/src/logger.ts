export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

const SEVERITY = { debug: 10, info: 20, warn: 30, error: 40, silent: Infinity } as const;

export function createLogger(
  level: LogLevel,
  write: (line: string) => void = (line) => void process.stdout.write(line),
): Logger {
  const threshold = SEVERITY[level];

  function log(severity: Exclude<LogLevel, 'silent'>, msg: string, fields?: LogFields): void {
    if (SEVERITY[severity] < threshold) return;
    const entry = {
      ...fields,
      level: severity,
      time: new Date().toISOString(),
      service: 'controller',
      msg,
    };
    write(`${JSON.stringify(entry)}\n`);
  }

  return {
    debug: (msg, fields) => log('debug', msg, fields),
    info: (msg, fields) => log('info', msg, fields),
    warn: (msg, fields) => log('warn', msg, fields),
    error: (msg, fields) => log('error', msg, fields),
  };
}
