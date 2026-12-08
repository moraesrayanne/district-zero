import { InvalidUsernameError, UsernameTakenError } from '../../modules/auth';
import { CliError, type Command } from '../command';

const TIME_ZONE = 'America/Sao_Paulo';

// "10/12/2026 14:30" in the time zone of the dashboard, whatever the one of the container is.
function formatLocal(date: Date): string {
  const parts = new Map(
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: TIME_ZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.get('day')}/${parts.get('month')}/${parts.get('year')} ${parts.get('hour')}:${parts.get('minute')}`;
}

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
