import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { LOG_LEVELS, type LogLevel } from '../platform/config';
import { DatabaseStartupError } from '../platform/db';
import { CliError, UsageError, type CliContext, type CliSession, type Command } from './command';
import { COMMON_OPTIONS, PROGRAM, renderCommandHelp, renderHelp } from './help';
import { type Output } from './output';

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;

// The log of a command stays quiet by default: it shares the terminal with what the person reads.
export const DEFAULT_LOG_LEVEL: LogLevel = 'warn';

export interface CliSettings {
  logLevel: LogLevel;
}

export interface CliDeps {
  commands: readonly Command[];
  output: Output;
  // Called only when a command is about to run, so --help and a wrong command never need the
  // configuration or the database.
  open(settings: CliSettings): CliSession | Promise<CliSession>;
}

const PARSE_PROBLEMS: Record<string, string> = {
  ERR_PARSE_ARGS_UNKNOWN_OPTION: 'Opção desconhecida.',
  ERR_PARSE_ARGS_INVALID_OPTION_VALUE: 'Uma opção está sem valor, ou recebeu um valor que não usa.',
  ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL: 'Argumento inesperado.',
};

function parseCommandArgs(command: Command, args: readonly string[]) {
  try {
    return parseArgs({
      args: [...args],
      options: { ...command.options, ...COMMON_OPTIONS },
      allowPositionals: (command.positionals?.length ?? 0) > 0,
    });
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : '';
    throw new UsageError(PARSE_PROBLEMS[code] ?? 'Os argumentos não puderam ser lidos.', {
      cause: error,
    });
  }
}

// --help is answered before this check, so it never asks for the arguments.
function checkPositionals(command: Command, positionals: readonly string[]) {
  const expected = command.positionals ?? [];
  const missing = expected[positionals.length];
  if (missing) throw new UsageError(`Falta informar: ${missing.name}.`);
  if (positionals.length > expected.length) throw new UsageError('Argumento a mais.');
}

function parseLogLevel(value: unknown): LogLevel {
  if (value === undefined) return DEFAULT_LOG_LEVEL;
  const level = LOG_LEVELS.find((candidate) => candidate === value);
  if (level) return level;
  throw new UsageError(`Nível de log inválido; use um de: ${LOG_LEVELS.join(', ')}.`);
}

// A short message and an id to look for in the log; never the stack on the screen.
function reportUnexpected(error: unknown, context: CliContext | undefined, output: Output) {
  const id = randomUUID().slice(0, 8);
  const name = error instanceof Error ? error.name : typeof error;
  const message = error instanceof Error ? error.message : String(error);

  if (!context) {
    output.error(`Erro inesperado ao preparar o comando: ${message}`);
    return;
  }
  context.logger.error({ errorId: id, errorName: name, errorMessage: message }, 'command failed');
  context.logger.debug({ errorId: id, err: error }, 'command failure details');
  output.error(`Erro inesperado. Id para procurar no log: ${id}`);
}

function report(error: unknown, command: Command, context: CliContext | undefined, output: Output) {
  if (error instanceof UsageError) {
    output.error(error.message);
    output.error(`Use "${PROGRAM} ${command.name} --help" para ver as opções.`);
    return EXIT_USAGE;
  }
  if (error instanceof CliError || error instanceof DatabaseStartupError) {
    output.error(error.message);
    return EXIT_FAILURE;
  }
  reportUnexpected(error, context, output);
  return EXIT_FAILURE;
}

// Runs one command line and returns the exit code: 0 success, 1 failure while running,
// 2 wrong use (unknown command or option).
export async function runCli(argv: readonly string[], deps: CliDeps): Promise<number> {
  const { commands, output } = deps;
  const [name, ...rest] = argv;

  if (name === undefined) {
    output.error(renderHelp(commands));
    return EXIT_USAGE;
  }
  if (name === '--help' || name === '-h') {
    output.line(renderHelp(commands));
    return EXIT_OK;
  }

  const command = commands.find((candidate) => candidate.name === name);
  if (!command) {
    output.error(`Comando desconhecido: ${name}\n`);
    output.error(renderHelp(commands));
    return EXIT_USAGE;
  }

  let session: CliSession | undefined;
  try {
    const { values, positionals } = parseCommandArgs(command, rest);
    if (values.help) {
      output.line(renderCommandHelp(command));
      return EXIT_OK;
    }
    checkPositionals(command, positionals);
    const logLevel = parseLogLevel(values['log-level']);
    session = await deps.open({ logLevel });
    await command.run(session.context, { values, positionals });
    return EXIT_OK;
  } catch (error) {
    return report(error, command, session?.context, output);
  } finally {
    session?.close();
  }
}
