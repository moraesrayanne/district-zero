import { useSyncExternalStore } from 'react';

import { DESKTOP_MIN_WIDTH_PX } from '@/shared/ui/breakpoint';

export const MOBILE_QUERY = `(max-width: ${DESKTOP_MIN_WIDTH_PX - 1}px)`;

function subscribe(onChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

function getSnapshot() {
  return window.matchMedia(MOBILE_QUERY).matches;
}

// A phone turned sideways reaches 768 px and counts as a computer (PRD §8.2).
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
