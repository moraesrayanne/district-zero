import type { ChangeIntent } from '@dz/shared';

export interface ChangeDescription {
  text: string;
  // The Workshop ID, shown beside the text in a secondary color.
  workshopId: string;
}

// Built from the intent alone: nothing of the game files is read to say what a change does.
export function describeChange(intent: ChangeIntent): ChangeDescription {
  const verb = intent.type === 'mod.install' ? 'Instalar' : 'Remover';
  return { text: `${verb} ${intent.title}`, workshopId: intent.workshopId };
}
