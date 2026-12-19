import path from 'node:path';
import { type DestinationStream } from 'pino';
import { createActivity } from '../modules/activity';
import { createAuth } from '../modules/auth';
import { createSystemClock } from '../platform/clock';
import { type Config } from '../platform/config';
import { createPasswordHasher, createSecretCipher } from '../platform/crypto';
import { DATABASE_FILE, openDatabase } from '../platform/db';
import { EventBus } from '../platform/events';
import { createLogger } from '../platform/logger';
import { type CliSession } from './command';
import { type Output } from './output';
import { type Prompter } from './prompt';

export interface CliContextOptions {
  output: Output;
  prompt: Prompter;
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

  // The bus has no listener: the API is another process, so what the CLI records reaches the
  // browser at its next read, not live.
  const activity = createActivity(database.db, { clock, events: new EventBus(), logger });
  const auth = createAuth(database.db, {
    clock,
    activity,
    hasher: createPasswordHasher(),
    cipher: createSecretCipher(config.totpKey),
  });

  return {
    context: {
      config,
      logger,
      clock,
      db: database.db,
      auth,
      output: options.output,
      prompt: options.prompt,
      version: options.version,
    },
    close: () => database.close(),
  };
}
