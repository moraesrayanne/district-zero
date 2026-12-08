import { redirect } from '@tanstack/react-router';

import { destinationFor } from '@/features/auth';

import type { SessionSource } from './session';

interface GuardArgs {
  context: { session: SessionSource };
  search: { redirect?: string };
}

// /login with a session already active has nothing to do: the person goes where they were going.
export async function redirectIfSignedIn({ context, search }: GuardArgs) {
  const session = await context.session.get();
  if (session.state !== 'active') return;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  throw redirect({ href: search.redirect ?? '/', replace: true });
}

// /login/2fa only makes sense while the API waits for the code. Any other session goes to the
// screen it belongs to, which also covers a code screen reloaded after the 10 minutes ran out.
export async function requireCodeStage({ context, search }: GuardArgs) {
  const session = await context.session.get();
  if (session.state === 'totp_required') return;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  if (session.state === 'active') throw redirect({ href: search.redirect ?? '/', replace: true });
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  throw redirect({ ...destinationFor(session, search.redirect), replace: true });
}

// /first-access/$step only makes sense for a session that is in that very step. Any other goes to
// where it belongs, which also covers a step typed by hand or left open in another tab.
export async function requireFirstAccessStep({
  context,
  search,
  params,
}: GuardArgs & { params: { step: string } }) {
  const session = await context.session.get();
  if (session.state === 'first_access' && session.step === params.step) return;
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  if (session.state === 'active') throw redirect({ href: search.redirect ?? '/', replace: true });
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
  throw redirect({ ...destinationFor(session, search.redirect), replace: true });
}
