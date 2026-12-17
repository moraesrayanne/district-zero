import { usePendingChanges } from './usePendingChanges';

// How many options of the Mundo wait for the next cycle: the badge of "Mundo" in the menu. The
// changes of the mods are counted on the Mods screen, not here.
export function useWorldPendingCount({ enabled = true }: { enabled?: boolean } = {}): number {
  const { data } = usePendingChanges({ enabled });
  return data?.filter((item) => item.intent.type === 'sandbox.set').length ?? 0;
}
