import { LastAdminError, UserNotFoundError } from '../../modules/auth';
import { CliError, type Command } from '../command';
import { parseRole, ROLE_LABELS } from './role-option';

export const setRoleCommand: Command = {
  name: 'set-role',
  summary: 'Muda o perfil de um usuário: "admin" (Administrador) ou "operator" (Operador).',
  positionals: [
    { name: 'usuário', description: 'Nome de login da pessoa.' },
    { name: 'perfil', description: '"admin" ou "operator".' },
  ],
  async run({ auth, output }, { positionals }) {
    const [name = '', rawRole = ''] = positionals;
    const role = parseRole(rawRole);

    const user = await auth.findUser(name);
    if (!user) throw new CliError(`O usuário "${name.trim().toLowerCase()}" não existe.`);

    let result;
    try {
      result = await auth.setUserRole(user.id, role);
    } catch (error) {
      if (error instanceof UserNotFoundError)
        throw new CliError(`O usuário "${user.username}" não existe.`);
      if (error instanceof LastAdminError) {
        throw new CliError(
          `"${user.username}" é o único Administrador e não pode ser rebaixado: crie ou promova outro Administrador antes.`,
        );
      }
      throw error;
    }

    if (!result.changed) {
      output.line(`${result.username} já é ${ROLE_LABELS[result.role]}. Nada foi alterado.`);
      return;
    }
    output.line(
      `Perfil de ${result.username} mudou de ${ROLE_LABELS[result.previous]} para ${ROLE_LABELS[result.role]}.`,
    );
    output.line(
      'A API já usa o novo perfil; a pessoa vê a mudança nas telas ao recarregar a página.',
    );
  },
};
