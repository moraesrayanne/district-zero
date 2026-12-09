import { type OperationHooks } from '../server';
import { type ChangesService } from './service';

// What the executor calls (ADR-0003): the pending changes are applied with the container stopped,
// before every start and after every stop. A restart does it after the stop, together with the
// copy of the file; the start that follows finds nothing pending.
export function createChangesHooks(service: Pick<ChangesService, 'applyPending'>): OperationHooks {
  return {
    beforeStart: async (context) => {
      await service.applyPending(context);
    },
    afterStop: async (context) => {
      await service.applyPending(context, { snapshot: context.kind === 'restart' });
    },
  };
}
