import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';

// Stands here until the Workshop search arrives (#98): the installed list already works alone.
export function WorkshopTab({ onShowInstalled }: { onShowInstalled: () => void }) {
  return (
    <EmptyState
      title="A busca na Workshop chega em breve"
      description="Por enquanto, a aba Instalados mostra os mods do servidor e permite removê-los."
      actions={
        <Button variant="secondary" onClick={onShowInstalled}>
          Ver mods instalados
        </Button>
      }
    />
  );
}
