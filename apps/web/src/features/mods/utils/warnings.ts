import type { ModWarning } from '@dz/shared';

// What each warning of the list says, in the words of the person, not the code of the API.
export function describeWarning(warning: ModWarning): string {
  if (warning.code === 'missing_dependency') {
    return `Precisa do Mod ID ${warning.modId}, que não está instalado.`;
  }
  if (warning.code === 'mod_id_not_in_item') {
    return `O Mod ID ${warning.modId} está na lista do servidor, mas este item da Workshop não o traz.`;
  }
  return `O Mod ID ${warning.modId} aparece mais de uma vez na lista do servidor.`;
}
