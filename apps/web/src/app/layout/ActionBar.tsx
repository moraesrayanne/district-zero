// Empty for now: the power buttons (E5-10) land here. Fixed at the bottom, with the room it takes
// reserved by AppShell and the device inset (notch, home bar) added on top.
export function ActionBar() {
  return (
    <aside
      aria-label="Ações do servidor"
      className="fixed inset-x-0 bottom-0 z-20 h-[calc(var(--spacing-action-bar)+env(safe-area-inset-bottom))] border-t border-line bg-surface-1 pb-[env(safe-area-inset-bottom)] md:left-(--spacing-nav)"
    />
  );
}
