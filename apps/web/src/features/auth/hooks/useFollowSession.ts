import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { destinationFor } from '../destination';
import { sessionQueryOptions } from '../session-query';

// Asks the API where the session stands now and goes to the screen that belongs to it. For when
// the screen in front of the person is no longer the right one (the step was done in another tab).
export function useFollowSession(redirect: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return async function followSession() {
    const session = await queryClient.fetchQuery({ ...sessionQueryOptions, staleTime: 0 });
    if (session.state === 'active') {
      await navigate({ href: redirect ?? '/', replace: true });
      return;
    }
    await navigate({ ...destinationFor(session, redirect), replace: true });
  };
}
