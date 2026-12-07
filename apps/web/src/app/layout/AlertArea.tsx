import { ConnectionBanner } from './ConnectionBanner';

// The alert banners of the Painel (E9-05) land here too.
export function AlertArea() {
  return (
    <aside aria-label="Alertas" className="px-page pt-page empty:hidden">
      <ConnectionBanner />
    </aside>
  );
}
