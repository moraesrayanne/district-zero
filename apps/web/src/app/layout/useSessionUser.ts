import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';

// Who is signed in, for the menu. The route guards read the same source on every navigation.
export function useSessionUser() {
  const { session } = useRouter().options.context;
  const { data } = useQuery({ queryKey: ['session'], queryFn: () => session.get() });
  return data ?? null;
}

export function useSignOut() {
  const router = useRouter();
  return async () => {
    await router.options.context.session.signOut();
    await router.navigate({ to: '/login', search: { redirect: undefined } });
  };
}
