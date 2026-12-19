import { type Clock } from '../platform/clock';
import { type Config } from '../platform/config';
import { type AuthService } from '../modules/auth';
import { type Db } from '../platform/db';
import { type Logger } from '../platform/logger';
import { type Output } from './output';
import { type Prompter } from './prompt';

// What a command receives: the same adapters the HTTP server gets, without the server, the
// supervisor and the timers.
export interface CliContext {
  config: Config;
  logger: Logger;
  clock: Clock;
  db: Db;
  auth: AuthService;
  output: Output;
  prompt: Prompter;
  version: string;
}

// An open context and the way to release what it holds (the database connection).
export interface CliSession {
  context: CliContext;
  close(): void;
}

export interface CommandOption {
  type: 'string' | 'boolean';
  short?: string;
  description: string;
}

// A required argument that comes by position (`create-user <usuário>`), in order.
export interface CommandPositional {
  name: string;
  description: string;
}

export interface CommandArgs {
  values: Readonly<Record<string, string | boolean | undefined>>;
  positionals: readonly string[];
}

export interface Command {
  name: string;
  summary: string;
  positionals?: readonly CommandPositional[];
  options?: Readonly<Record<string, CommandOption>>;
  run(context: CliContext, args: CommandArgs): void | Promise<void>;
}

// A failure the person can understand from the message alone: exit code 1, no log entry.
export class CliError extends Error {}

// Wrong use of the command line: exit code 2, followed by the help of the command.
export class UsageError extends Error {}
