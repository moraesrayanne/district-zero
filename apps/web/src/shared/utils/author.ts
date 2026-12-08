import type { Author } from '@dz/shared';

// The automatic actions (idle shutdown, backup) are signed by the system, never by a person.
export function authorName(author: Author): string {
  return author.kind === 'user' ? author.name : 'Sistema';
}
