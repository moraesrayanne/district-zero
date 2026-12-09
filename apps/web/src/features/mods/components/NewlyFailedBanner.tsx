import { Banner } from '@/shared/ui/Banner';
import { Button } from '@/shared/ui/primitives/button';

import { useNewlyFailed } from '../hooks/useNewlyFailed';

// The last start checked the mods and some of them did not load: said at the top, because the
// person is usually looking at the list to find out which one.
export function NewlyFailedBanner() {
  const { modIds, dismiss } = useNewlyFailed();
  if (modIds.length === 0) return null;

  return (
    <Banner
      tone="danger"
      title={
        modIds.length === 1
          ? 'Um mod novo não carregou'
          : `${modIds.length} mods novos não carregaram`
      }
      description={`Mod IDs: ${modIds.join(', ')}. A lista mostra a situação de cada um.`}
      actions={
        <Button size="sm" variant="secondary" onClick={dismiss}>
          Dispensar
        </Button>
      }
    />
  );
}
