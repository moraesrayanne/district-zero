import { Role } from '@dz/shared';
import { CliError, type CommandOption } from '../command';

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  admin: 'Administrador',
  operator: 'Operador',
};

export const ROLE_OPTION: CommandOption = {
  type: 'string',
  description:
    'Perfil: "admin" (Administrador, tudo) ou "operator" (Operador, liga e desliga o servidor e vê o resto). Padrão: admin.',
};

export function parseRole(value: unknown): Role {
  const parsed = Role.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new CliError('Perfil inválido: use "admin" (Administrador) ou "operator" (Operador).');
}
