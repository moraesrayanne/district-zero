import { type Command, type CommandOption } from './command';

export const PROGRAM = 'cli';

export const COMMON_OPTIONS: Readonly<Record<string, CommandOption>> = {
  help: { type: 'boolean', short: 'h', description: 'Mostra esta ajuda.' },
  'log-level': {
    type: 'string',
    description: 'Nível do log técnico, que vai para a saída de erro (padrão: warn).',
  },
};

function table(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(...rows.map(([label]) => label.length));
  return rows.map(([label, text]) => `  ${label.padEnd(width)}  ${text}`);
}

function describeOption(name: string, option: CommandOption): string {
  const short = option.short ? `-${option.short}, ` : '';
  const value = option.type === 'string' ? ' <valor>' : '';
  return `${short}--${name}${value}`;
}

export function renderHelp(commands: readonly Command[]): string {
  const rows = commands.map((command): [string, string] => [command.name, command.summary]);
  return [
    `Uso: ${PROGRAM} <comando> [opções]`,
    '',
    'Comandos:',
    ...table(rows),
    '',
    'Opções:',
    ...table(
      Object.entries(COMMON_OPTIONS).map(([name, o]) => [describeOption(name, o), o.description]),
    ),
    '',
    `Use "${PROGRAM} <comando> --help" para ver as opções de um comando.`,
  ].join('\n');
}

export function renderCommandHelp(command: Command): string {
  const options = { ...command.options, ...COMMON_OPTIONS };
  const positionals = command.positionals ?? [];
  const usage = [PROGRAM, command.name, ...positionals.map(({ name }) => `<${name}>`), '[opções]'];
  return [
    `Uso: ${usage.join(' ')}`,
    '',
    command.summary,
    '',
    ...(positionals.length > 0
      ? [
          'Argumentos:',
          ...table(positionals.map(({ name, description }) => [`<${name}>`, description])),
          '',
        ]
      : []),
    'Opções:',
    ...table(Object.entries(options).map(([name, o]) => [describeOption(name, o), o.description])),
  ].join('\n');
}
