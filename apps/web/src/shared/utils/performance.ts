// What `docs/quality.md` measures: Lighthouse lists this mark under "User Timing". The goal of the
// PRD (section 9) is the time from the start of the navigation to the Painel showing the state of
// the server, so the mark goes out when the state is first on screen, and only once.
export const PANEL_READY_MARK = 'dz:panel-ready';

export function markPanelReady(): void {
  if (typeof performance === 'undefined') return;
  if (performance.getEntriesByName(PANEL_READY_MARK).length > 0) return;
  performance.mark(PANEL_READY_MARK);
}
