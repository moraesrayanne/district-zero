import { describe, expect, it, vi } from 'vitest';
import { createCapturedLogger } from '../platform/logger';
import { CliError, UsageError, type CliContext, type CliSession, type Command } from './command';
import { createMemoryOutput } from './test-output';
import { runCli } from './run';

function setup(commands: Command[]) {
  const output = createMemoryOutput();
  const captured = createCapturedLogger({ env: 'test', logLevel: 'debug' });
  const close = vi.fn();
  const open = vi.fn((): CliSession => ({
    context: { logger: captured.logger, output } as unknown as CliContext,
    close,
  }));
  const run = (...argv: string[]) => runCli(argv, { commands, output, open });
  return { run, output, captured, open, close };
}

const hello: Command = {
  name: 'hello',
  summary: 'Diz olá.',
  options: { name: { type: 'string', description: 'Quem recebe o olá.' } },
  run: ({ output }, { values }) => output.line(`Olá, ${String(values.name ?? 'mundo')}`),
};
const greet: Command = {
  name: 'greet',
  summary: 'Cumprimenta alguém.',
  positionals: [{ name: 'pessoa', description: 'Quem recebe o cumprimento.' }],
  run: ({ output }, { positionals }) => output.line(`Oi, ${positionals.join(',')}`),
};
const boom: Command = {
  name: 'boom',
  summary: 'Falha de propósito.',
  run: () => {
    throw new Error('segredo-no-erro');
  },
};
const refuse: Command = {
  name: 'refuse',
  summary: 'Recusa com mensagem.',
  run: () => {
    throw new CliError('Não deu: o usuário não existe.');
  },
};
const misuse: Command = {
  name: 'misuse',
  summary: 'Uso errado.',
  run: () => {
    throw new UsageError('Falta informar a opção --name.');
  },
};

describe('runCli', () => {
  it('lists every registered command with its summary on --help and exits 0', async () => {
    const { run, output, open } = setup([hello, boom]);

    expect(await run('--help')).toBe(0);

    expect(output.stdout()).toContain('hello');
    expect(output.stdout()).toContain('Diz olá.');
    expect(output.stdout()).toContain('boom');
    expect(output.stdout()).toContain('Falha de propósito.');
    expect(open).not.toHaveBeenCalled();
  });

  it('shows the help and exits 2 for an unknown command, without opening the context', async () => {
    const { run, output, open } = setup([hello]);

    expect(await run('nope')).toBe(2);

    expect(output.stderr()).toContain('Comando desconhecido: nope');
    expect(output.stderr()).toContain('Diz olá.');
    expect(output.stdout()).toBe('');
    expect(open).not.toHaveBeenCalled();
  });

  it('shows the help and exits 2 when no command is given', async () => {
    const { run, output } = setup([hello]);

    expect(await run()).toBe(2);

    expect(output.stderr()).toContain('Uso: cli <comando>');
  });

  it('exits 2 for an unknown option and points to the help of the command', async () => {
    const { run, output, open } = setup([hello]);

    expect(await run('hello', '--nope')).toBe(2);

    expect(output.stderr()).toContain('Opção desconhecida');
    expect(output.stderr()).toContain('cli hello --help');
    expect(open).not.toHaveBeenCalled();
  });

  it('exits 2 for an option without its value and for a stray argument', async () => {
    const { run } = setup([hello]);

    expect(await run('hello', '--name')).toBe(2);
    expect(await run('hello', 'sobrando')).toBe(2);
  });

  it('hands the positional arguments to the command', async () => {
    const { run, output } = setup([greet]);

    expect(await run('greet', 'ana', '--log-level', 'debug')).toBe(0);

    expect(output.stdout()).toBe('Oi, ana\n');
  });

  it('exits 2 when a required positional is missing or there is one too many', async () => {
    const { run, output, open } = setup([greet]);

    expect(await run('greet')).toBe(2);
    expect(output.stderr()).toContain('Falta informar: pessoa.');
    expect(await run('greet', 'ana', 'bia')).toBe(2);
    expect(output.stderr()).toContain('Argumento a mais.');
    expect(open).not.toHaveBeenCalled();
  });

  it('lists the positionals in the usage line and in the help of the command', async () => {
    const { run, output } = setup([greet]);

    expect(await run('greet', '--help')).toBe(0);

    expect(output.stdout()).toContain('Uso: cli greet <pessoa> [opções]');
    expect(output.stdout()).toContain('Quem recebe o cumprimento.');
  });

  it('shows the options of a command on <command> --help', async () => {
    const { run, output, open } = setup([hello]);

    expect(await run('hello', '--help')).toBe(0);

    expect(output.stdout()).toContain('--name <valor>');
    expect(output.stdout()).toContain('Quem recebe o olá.');
    expect(output.stdout()).toContain('--log-level');
    expect(open).not.toHaveBeenCalled();
  });

  it('runs the command with its options and closes the session', async () => {
    const { run, output, close } = setup([hello]);

    expect(await run('hello', '--name', 'Rayanne')).toBe(0);

    expect(output.stdout()).toBe('Olá, Rayanne\n');
    expect(close).toHaveBeenCalledOnce();
  });

  it('opens the context with the quiet log level unless --log-level says otherwise', async () => {
    const { run, open } = setup([hello]);

    await run('hello');
    await run('hello', '--log-level', 'debug');

    expect(open).toHaveBeenNthCalledWith(1, { logLevel: 'warn' });
    expect(open).toHaveBeenNthCalledWith(2, { logLevel: 'debug' });
  });

  it('rejects an invalid log level with exit 2', async () => {
    const { run, output, open } = setup([hello]);

    expect(await run('hello', '--log-level', 'barulhento')).toBe(2);

    expect(output.stderr()).toContain('Nível de log inválido');
    expect(open).not.toHaveBeenCalled();
  });

  it('exits 1 with the message of an expected failure, and closes the session', async () => {
    const { run, output, close } = setup([refuse]);

    expect(await run('refuse')).toBe(1);

    expect(output.stderr()).toBe('Não deu: o usuário não existe.\n');
    expect(close).toHaveBeenCalledOnce();
  });

  it('exits 2 with the message when the command reports a usage error', async () => {
    const { run, output } = setup([misuse]);

    expect(await run('misuse')).toBe(2);

    expect(output.stderr()).toContain('Falta informar a opção --name.');
    expect(output.stderr()).toContain('cli misuse --help');
  });

  it('exits 1 on an unexpected error with a short message and an id, never the stack', async () => {
    const { run, output, captured, close } = setup([boom]);

    expect(await run('boom')).toBe(1);

    const screen = output.stderr();
    const id = /Id para procurar no log: (\w+)/.exec(screen)?.[1];
    expect(id).toBeTruthy();
    expect(screen).not.toContain('segredo-no-erro');
    expect(screen).not.toContain('at ');
    expect(captured.lines().some((line) => line.errorId === id)).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it('keeps the stack out of the log at the default level', async () => {
    const warn = createCapturedLogger({ env: 'test', logLevel: 'warn' });
    const output = createMemoryOutput();
    const session: CliSession = {
      context: { logger: warn.logger, output } as unknown as CliContext,
      close: () => undefined,
    };

    await runCli(['boom'], { commands: [boom], output, open: () => session });

    expect(warn.lines()).toHaveLength(1);
    expect(warn.text()).not.toContain('"stack"');
  });

  it('exits 1 with the message when the context cannot be opened for an expected reason', async () => {
    const output = createMemoryOutput();
    const open = () => {
      throw new CliError('Configuração inválida:\n  - DZ_DATA_DIR: obrigatória');
    };

    expect(await runCli(['hello'], { commands: [hello], output, open })).toBe(1);

    expect(output.stderr()).toContain('DZ_DATA_DIR');
  });

  it('exits 1 without a log id when the context fails for an unknown reason', async () => {
    const output = createMemoryOutput();
    const open = () => {
      throw new Error('quebrou ao abrir');
    };

    expect(await runCli(['hello'], { commands: [hello], output, open })).toBe(1);

    expect(output.stderr()).toContain('quebrou ao abrir');
  });
});
