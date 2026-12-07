import path from 'node:path';
import { type DestinationStream } from 'pino';
import { createSystemClock } from '../platform/clock';
import { type Config } from '../platform/config';
import { DATABASE_FILE, openDatabase } from '../platform/db';
import { createLogger } from '../platform/logger';
import { type CliSession } from './command';
import { type Output } from './output';

export interface CliContextOptions {
  output: Output;
  version: string;
  // Where the technical log goes. The terminal's stderr: stdout carries only what the person reads.
  logDestination: DestinationStream;
  warnings?: readonly string[];
}

// The composition root of the CLI: the same adapters as createApp (config, logger, clock and the
// migrated database), without HTTP, supervisor, controller or timers. Services of the modules get
// wired here as the commands that need them arrive.
export function createCliContext(config: Config, options: CliContextOptions): CliSession {
  const logger = createLogger(config, options.logDestination);
  const clock = createSystemClock();
  const database = openDatabase(path.join(config.dirs.data, DATABASE_FILE), { clock, logger });
  for (const warning of options.warnings ?? []) logger.warn(warning);

  return {
    context: {
      config,
      logger,
      clock,
      db: database.db,
      output: options.output,
      version: options.version,
    },
    close: () => database.close(),
  };
}
