import { createLogger, type Logger } from '../logger';

export function captureLogger(): { logger: Logger; output: () => string; lines: () => unknown[] } {
  const written: string[] = [];
  const logger = createLogger('debug', (line) => void written.push(line));
  return {
    logger,
    output: () => written.join(''),
    lines: () =>
      written
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as unknown),
  };
}
