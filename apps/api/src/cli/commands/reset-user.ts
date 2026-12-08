import { UserNotFoundError } from '../../modules/auth';
import { CliError, type Command } from '../command';
import { formatLocal } from '../format-local';

export const resetUserCommand: Command = {
  name: 'reset-user',
  summary: 'Redefine a senha e o 2FA de um administrador e encerra as sessões dele.',
  positionals: [{ name: 'usuário', description: 'Nome de login da pessoa.' }],
  options: {
    yes: {
      type: 'boolean',
      short: 'y',
      description: 'Confirma sem perguntar. É o único jeito sem terminal interativo.',
    },
  },
  async run({ auth, output, prompt }, { positionals, values }) {
    const [name = ''] = positionals;

    const user = await auth.findUser(name);
    if (!user) throw new CliError(`O usuário "${name.trim().toLowerCase()}" não existe.`);

    if (values.yes !== true) {
      if (!prompt.interactive) {
        throw new CliError('Sem terminal interativo: use --yes para confirmar.');
      }
      const confirmed = await prompt.confirm(
        `Redefinir a senha e o 2FA de ${user.username}? Isso encerra todas as sessões dela.`,
      );
      if (!confirmed) throw new CliError('Nada foi alterado.');
    }

    let reset;
    try {
      reset = await auth.resetUser(user.id);
    } catch (error) {
      if (error instanceof UserNotFoundError)
        throw new CliError(`O usuário "${user.username}" não existe.`);
      throw error;
    }

    output.line(`Senha e 2FA redefinidos: ${reset.username}`);
    output.line(`Senha temporária: ${reset.temporaryPassword}`);
    output.line(
      `Válida até: ${formatLocal(reset.temporaryPasswordExpiresAt)} (horário de Brasília)`,
    );
    output.line(`Sessões encerradas: ${reset.sessionsEnded}`);
    output.line();
    output.line('Anote a senha agora: ela não será mostrada de novo.');
    output.line(
      'Próximo passo: no próximo login, a pessoa refaz o primeiro acesso e cadastra o celular de novo.',
    );
  },
};
