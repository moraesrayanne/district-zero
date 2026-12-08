import type { LoginBody } from '@dz/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { ApiError } from '@/shared/api/errors';

import { login } from '../api';
import { destinationFor } from '../destination';
import { sessionQueryOptions } from '../session-query';
import { usePending } from './usePending';

// The password is checked; what comes next (the code, or the first access) is up to the API, so
// the session is read again and the screen follows it. Not a useMutation on purpose: it would
// keep the body, which holds the password, in the query cache for five minutes.
export function useLogin(redirect: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { isPending, run } = usePending();

  async function submit(body: LoginBody) {
    await run(async () => {
      await login(body);
      const session = await queryClient.fetchQuery({ ...sessionQueryOptions, staleTime: 0 });
      // A browser that drops the cookie would leave the person on this screen with no message.
      if (session.state === 'anonymous') throw new ApiError(0, 'SERVICE_UNAVAILABLE');
      if (session.state === 'active') {
        await navigate({ href: redirect ?? '/', replace: true });
        return;
      }
      await navigate({ ...destinationFor(session, redirect), replace: true });
    });
  }

  return { submit, isPending };
}
