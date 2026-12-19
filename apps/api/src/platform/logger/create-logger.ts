// The single logger of the API: the HTTP server, the supervisor, the collectors and the CLI
// all use this instance (or a child of it).
//
// Rule for the whole project: never pass the content of a game file, a request body or a whole
// configuration object to the logger. Redaction works on keys, so a secret interpolated into a
// message or an error message is not caught. Log identifiers and counts, not content.
import pino, { type DestinationStream, type Logger } from 'pino';
import { type Config } from '../config';
import { CENSOR, REDACT_PATHS } from './redaction';
import { serializeRequest, serializeResponse } from './serializers';

export type { Logger };

export function createLogger(
  config: Pick<Config, 'env' | 'logLevel'>,
  destination?: DestinationStream,
): Logger {
  const options: pino.LoggerOptions = {
    level: config.logLevel,
    base: { service: 'api' },
    redact: { paths: REDACT_PATHS, censor: CENSOR },
    serializers: { req: serializeRequest, res: serializeResponse },
  };

  // pino-pretty is a dev dependency: production never loads it and writes plain JSON.
  if (config.env === 'development' && !destination) {
    return pino({
      ...options,
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'SYS:HH:MM:ss', ignore: 'service' },
      },
    });
  }

  return pino(options, destination);
}
