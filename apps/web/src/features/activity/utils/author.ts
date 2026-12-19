import type { ActivityAuthor } from '@dz/shared';

export function authorLabel(author: ActivityAuthor): string {
  if (author.kind === 'user') return author.name;
  return author.kind === 'system' ? 'Sistema' : 'Usuário removido';
}
