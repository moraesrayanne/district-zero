import { redirect, type ParsedLocation } from '@tanstack/react-router';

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
  if (session) return;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  throw redirect({ to: '/login', search: { redirect: location.href }, replace: true });
}
