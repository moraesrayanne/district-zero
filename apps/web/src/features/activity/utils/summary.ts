import { authorLabel } from './author';
import { describeActivity } from './describe';
import type { TimelineItem } from '../api';

// "Sistema desligou o servidor": the one line of the shortcut in the Painel.
export function summarizeActivity(item: Pick<TimelineItem, 'author' | 'action' | 'details'>) {
  return `${authorLabel(item.author)} ${describeActivity(item.action, item.details, item.author).text}`;
}
