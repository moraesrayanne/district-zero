import type { UndoPreviewResponse } from '@dz/shared';

import { authorName } from '@/shared/utils/author';

import { describeChange } from './describe';

const KEY_LABELS = { Mods: 'Mods', WorkshopItems: 'Workshop IDs', Map: 'mapas' } as const;
const WORLD_LABEL = 'opções do mundo';

// What the password confirms, in words: which changes go back, which lines of the file they
// touch and how many pending ones ride along on the new start. No value of the file is in it.
export function undoSummary(preview: UndoPreviewResponse): string {
  const changes = preview.changes
    .map((change) => `${describeChange(change.intent).text} (${authorName(change.author)})`)
    .join('; ');
  const lines = [
    ...new Set(
      preview.keys.map((entry) =>
        entry.file === 'sandboxVars' ? WORLD_LABEL : KEY_LABELS[entry.key],
      ),
    ),
  ].join(', ');
  const pending =
    preview.pendingCount === 0
      ? ''
      : preview.pendingCount === 1
        ? ' Mais 1 mudança pendente será aplicada ao ligar.'
        : ` Mais ${preview.pendingCount} mudanças pendentes serão aplicadas ao ligar.`;

  return `Vai desfazer: ${changes}. As linhas de ${lines} voltam a como estavam, e o servidor tenta ligar de novo.${pending}`;
}
