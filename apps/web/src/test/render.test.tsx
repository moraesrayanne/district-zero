import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createTestQueryClient, renderWithProviders } from './render';

function Probe() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['probe'], queryFn: () => Promise.resolve('loaded') });

  return (
    <div>
      <p>path:{router.state.location.pathname}</p>
      <p>retry:{String(queryClient.getDefaultOptions().queries?.retry)}</p>
      <p>data:{data}</p>
      <Link to="/mods">Mods</Link>
    </div>
  );
}

describe('renderWithProviders', () => {
  it('renders the component at the given route with a query client and a router', async () => {
    await renderWithProviders(<Probe />, { route: '/activity' });

    expect(screen.getByText('path:/activity')).toBeInTheDocument();
    expect(screen.getByText('retry:false')).toBeInTheDocument();
    expect(await screen.findByText('data:loaded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mods' })).toHaveAttribute('href', '/mods');
  });

  it('passes the session to the router context', async () => {
    const session = { get: () => Promise.resolve(null), signOut: () => Promise.resolve() };

    const { router } = await renderWithProviders(<Probe />, { session });

    expect(router.options.context.session).toBe(session);
  });

  it('uses a new query client in each call', () => {
    expect(createTestQueryClient()).not.toBe(createTestQueryClient());
  });
});
