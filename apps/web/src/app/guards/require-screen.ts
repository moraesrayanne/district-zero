import { redirect } from '@tanstack/react-router';

import { isScreenOpen, type GatedScreen } from '../features';

// For the beforeLoad of a screen outside the first version: while it is closed, its address
// leads back to the Painel.
export function requireScreen(screen: GatedScreen) {
  if (isScreenOpen(screen)) return;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  throw redirect({ to: '/', replace: true });
}
