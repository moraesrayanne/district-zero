import type { UndoPreviewResponse } from '@dz/shared';

import { authorName } from '@/shared/utils/author';

import { describeChange } from './describe';

const KEY_LABELS = { Mods: 'Mods', WorkshopItems: 'Workshop IDs', Map: 'mapas' } as const;
const WORLD_LABEL = 'opções do mundo';
const OPTIONS_IN_FULL = 3;
const OPTION_NAMES_MAX = 5;

function manyOptions(options: UndoPreviewResponse['changes']): string {
  const names = options.flatMap(({ intent }) =>
    intent.type === 'sandbox.set' ? [intent.name] : [],
  );
  const shown = names.slice(0, OPTION_NAMES_MAX).join(', ');
  const rest = names.length - OPTION_NAMES_MAX;
  return `${names.length} opções do Mundo: ${shown}${rest > 0 ? ` e mais ${rest}` : ''}`;
}

// What the password confirms, in words: which changes go back, which lines of the file they
// touch and how many pending ones ride along on the new start. No value of the file is in it.
export function undoSummary(preview: UndoPreviewResponse): string {
  const options = preview.changes.filter((change) => change.intent.type === 'sandbox.set');
  const others = preview.changes.filter((change) => change.intent.type !== 'sandbox.set');
  // A few options are told one by one, with before and after; many are named in short.
  const listed = options.length > OPTIONS_IN_FULL ? [] : options;
  const changes = [
    ...others
      .concat(listed)
      .map((change) => `${describeChange(change.intent).text} (${authorName(change.author)})`),
    ...(options.length > OPTIONS_IN_FULL ? [manyOptions(options)] : []),
  ].join('; ');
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
