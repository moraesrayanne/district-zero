import { ConnectionBanner } from './ConnectionBanner';

// The alert banners of the Painel (E9-05) land here too. It takes no room while it is empty.
export function AlertArea() {
  return (
    <aside aria-label="Alertas" className="flex flex-col gap-(--dz-gap) empty:hidden">
      <ConnectionBanner />
    </aside>
  );
}
