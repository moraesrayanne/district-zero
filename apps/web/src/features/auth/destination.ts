import type { SessionState } from '@dz/shared';

type PendingState = Exclude<SessionState, { state: 'active' }>;

// Where a session that is not active belongs. The guards and the login screens share it, so the
// two never disagree about which screen comes next.
export function destinationFor(state: PendingState, redirect: string | undefined) {
  switch (state.state) {
    case 'anonymous':
      return { to: '/login', search: { redirect, reason: state.reason } } as const;
    case 'totp_required':
      return { to: '/login/2fa', search: { redirect } } as const;
    case 'first_access':
      return {
        to: '/first-access/$step',
        params: { step: state.step },
        search: { redirect },
      } as const;
  }
}
