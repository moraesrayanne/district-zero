import { Writable } from 'node:stream';
import { createLogger, type Logger } from './create-logger';
import { type Config } from '../config';

// Logger that keeps its output in memory, so tests can prove what did (not) reach the log.
export function createCapturedLogger(config: Pick<Config, 'env' | 'logLevel'>): {
  logger: Logger;
  lines: () => Record<string, unknown>[];
  text: () => string;
} {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });

  return {
    logger: createLogger(config, destination),
    text: () => chunks.join(''),
    lines: () =>
      chunks
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}
