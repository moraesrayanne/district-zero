import { InvalidUsernameError, UsernameTakenError } from '../../modules/auth';
import { CliError, type Command } from '../command';
import { formatLocal } from '../format-local';
import { parseRole, ROLE_LABELS, ROLE_OPTION } from './role-option';

export const createUserCommand: Command = {
  name: 'create-user',
  summary:
    'Cria um usuário (Administrador, ou Operador com --role operator) com uma senha temporária, mostrada uma única vez.',
  positionals: [
    { name: 'usuário', description: 'Nome de login: 3 a 32 letras, números, ".", "_" ou "-".' },
  ],
  options: { role: ROLE_OPTION },
  async run({ auth, output }, { positionals, values }) {
    const [name = ''] = positionals;
    const role = values.role === undefined ? 'admin' : parseRole(values.role);

    let created;
    try {
      created = await auth.createUser(name, role);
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
    output.line(`Perfil: ${ROLE_LABELS[created.role]}`);
    output.line(`Senha temporária: ${created.temporaryPassword}`);
    output.line(
      `Válida até: ${formatLocal(created.temporaryPasswordExpiresAt)} (horário de Brasília)`,
    );
    output.line();
    output.line('Anote a senha agora: ela não será mostrada de novo.');
    output.line('Próximo passo: entre no dashboard com esta senha para fazer o primeiro acesso.');
  },
};
