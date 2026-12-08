import { InvalidUsernameError, UsernameTakenError } from '../../modules/auth';
import { CliError, type Command } from '../command';
import { formatLocal } from '../format-local';

export const createUserCommand: Command = {
  name: 'create-user',
  summary: 'Cria um administrador com uma senha temporária, mostrada uma única vez.',
  positionals: [
    { name: 'usuário', description: 'Nome de login: 3 a 32 letras, números, ".", "_" ou "-".' },
  ],
  async run({ auth, output }, { positionals }) {
    const [name = ''] = positionals;

    let created;
    try {
      created = await auth.createUser(name);
    } catch (error) {
      if (error instanceof InvalidUsernameError) {
        throw new CliError(
          'Nome de usuário inválido: use de 3 a 32 caracteres, só letras, números, ".", "_" e "-".',
        );
      }
      if (error instanceof UsernameTakenError) {
        throw new CliError(`O usuário "${error.username}" já existe.`);
      }
      throw error;
    }

    output.line(`Usuário criado: ${created.username}`);
    output.line(`Senha temporária: ${created.temporaryPassword}`);
    output.line(
      `Válida até: ${formatLocal(created.temporaryPasswordExpiresAt)} (horário de Brasília)`,
    );
    output.line();
    output.line('Anote a senha agora: ela não será mostrada de novo.');
    output.line('Próximo passo: entre no dashboard com esta senha para fazer o primeiro acesso.');
  },
};
