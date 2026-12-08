import { redirect, type ParsedLocation } from '@tanstack/react-router';

import { destinationFor } from '@/features/auth';

import { safeRedirect } from './safe-redirect';
import type { SessionSource } from './session';

// For the beforeLoad of every protected route. It is a convenience: the API decides who gets in.
export async function requireSession({
  context,
  location,
}: {
  context: { session: SessionSource };
  location: Pick<ParsedLocation, 'href'>;
}) {
  const session = await context.session.get();
  if (session.state === 'active') return;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  throw redirect({ ...destinationFor(session, safeRedirect(location.href)), replace: true });
}
