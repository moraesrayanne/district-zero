import type { ChangeIntent } from '@dz/shared';

export interface ChangeDescription {
  text: string;
  // The Workshop ID, shown beside the text in a secondary color; only a mod has one.
  workshopId?: string;
}

// Built from the intent alone: nothing of the game files is read to say what a change does. The
// texts of an option are the ones the person saw when they made the change.
export function describeChange(intent: ChangeIntent): ChangeDescription {
  if (intent.type === 'sandbox.set') {
    return { text: `Mudar ${intent.name}: ${intent.previousText} para ${intent.valueText}` };
  }
  const verb = intent.type === 'mod.install' ? 'Instalar' : 'Remover';
  return { text: `${verb} ${intent.title}`, workshopId: intent.workshopId };
}
