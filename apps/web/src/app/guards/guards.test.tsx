import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createQueryClient } from '@/app/query-client';
import { ApiError } from '@/shared/api/errors';
import { notifyUnauthorized } from '@/shared/api/unauthorized';
import { axe } from '@/test/axe';
import { installMatchMedia, setViewportWidth } from '@/test/match-media';
import { authState } from '@/test/msw';
import { renderApp } from '@/test/render-app';

import type { SessionSource } from './session';

const NOTICE = 'Esta área só está disponível no computador';
const PAINEL = 'Boas-vindas, sobrevivente.';
const noSession: SessionSource = { get: () => Promise.resolve({ state: 'anonymous' }) };
const activeSession = (username = 'teste'): SessionSource => ({
  get: () => Promise.resolve({ state: 'active', user: { id: 1, username, role: 'admin' } }),
});

describe('DesktopOnlyNotice', () => {
  it.each(['/mods', '/activity', '/account', '/backups', '/log', '/players/history'])(
    'replaces %s on a phone',
    async (path) => {
      installMatchMedia(375);
      await renderApp(path);

      expect(await screen.findByRole('heading', { level: 1, name: NOTICE })).toBeInTheDocument();
      expect(screen.queryByText(/em construção/)).not.toBeInTheDocument();
    },
  );

  it('shows the screen on a computer', async () => {
    await renderApp('/mods');

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('has a way back to the Painel', async () => {
    const user = userEvent.setup();
    installMatchMedia(375);
    await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: NOTICE });

    await user.click(screen.getByRole('link', { name: 'Ir para o Painel' }));

    expect(await screen.findByRole('heading', { level: 1, name: PAINEL })).toBeInTheDocument();
  });

  it('does not show the notice on the Painel', async () => {
    installMatchMedia(375);
    await renderApp('/');

    expect(await screen.findByRole('heading', { level: 1, name: PAINEL })).toBeInTheDocument();
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('swaps with the screen when the phone is rotated, without reloading', async () => {
    installMatchMedia(375);
    const { router } = await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: NOTICE });

    setViewportWidth(844);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/mods');

    setViewportWidth(390);
    expect(await screen.findByRole('heading', { level: 1, name: NOTICE })).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    installMatchMedia(375);
    const { container } = await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: NOTICE });

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('menu', () => {
  it('has no side menu on a phone, only the account button', async () => {
    installMatchMedia(375);
    await renderApp('/');
    await screen.findByRole('heading', { level: 1, name: PAINEL });

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conta de admin' })).toBeInTheDocument();
  });

  it('has the areas of the MVP and the account on a computer', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });

    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Painel', 'Mods', 'Mundo', 'Atividade', 'Backups', 'Log']);
    expect(screen.getByRole('link', { name: /Administrador/ })).toHaveAttribute('href', '/account');
  });
});

describe('requireSession', () => {
  it.each(['/', '/mods', '/activity', '/account'])(
    'sends %s to the login when there is no session',
    async (path) => {
      const { router } = await renderApp(path, { session: noSession });

      expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/login');
      expect(router.state.location.search).toEqual({ redirect: path });
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    },
  );

  it('keeps the query and hash of the address it came from', async () => {
    const { router } = await renderApp('/mods?tab=installed#top', { session: noSession });

    await screen.findByRole('heading', { level: 1, name: 'Entrar' });

    expect(router.state.location.search).toEqual({ redirect: '/mods?tab=installed#top' });
  });

  it('lets the person in when there is a session', async () => {
    await renderApp('/mods', { session: activeSession() });

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
  });

  it('leaves the login and first access open without a session', async () => {
    await renderApp('/login', { session: noSession });
    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
  });

  it('sends first access without a session to the login', async () => {
    const { router } = await renderApp('/first-access/password', { session: noSession });

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('keeps an internal redirect on the login address', async () => {
    const { router } = await renderApp('/login?redirect=/activity', { session: noSession });

    await screen.findByRole('heading', { level: 1, name: 'Entrar' });

    expect(router.state.location.search).toEqual({ redirect: '/activity' });
  });

  it.each(['//site.com', 'https://site.com', '/\\site.com'])(
    'ignores the external redirect %s',
    async (value) => {
      const { router } = await renderApp(`/login?redirect=${encodeURIComponent(value)}`, {
        session: noSession,
      });

      await screen.findByRole('heading', { level: 1, name: 'Entrar' });

      expect(router.state.location.search).toEqual({ redirect: undefined });
    },
  );

  it('goes back to where the person was once the session exists', async () => {
    let session: Awaited<ReturnType<SessionSource['get']>> = { state: 'anonymous' };
    const source: SessionSource = { get: () => Promise.resolve(session) };
    const { router } = await renderApp('/mods', { session: source });
    await screen.findByRole('heading', { level: 1, name: 'Entrar' });

    // What the login screen (E3-10) does after signing in.
    session = { state: 'active', user: { id: 1, username: 'teste', role: 'admin' } };
    await router.navigate({ to: router.state.location.search.redirect ?? '/' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
  });
});

describe('401 from the API', () => {
  it('sends the person to the login once, however many requests fail, and clears the cache', async () => {
    const { router, queryClient } = await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: 'Mods' });
    queryClient.setQueryData(['teste'], { secret: true });
    const navigate = vi.spyOn(router, 'navigate');

    authState.signedOut();
    notifyUnauthorized();
    notifyUnauthorized();
    notifyUnauthorized();

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toEqual({ redirect: '/mods' });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('is triggered by a failed query of the real client', async () => {
    const queryClient = createQueryClient();
    const { router } = await renderApp('/account', { queryClient });
    await screen.findByRole('heading', { level: 1, name: 'Conta' });

    authState.signedOut();
    await queryClient
      .fetchQuery({
        queryKey: ['me'],
        queryFn: () => Promise.reject(new ApiError(401, 'UNAUTHORIZED')),
      })
      .catch(() => undefined);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(router.state.location.search).toEqual({ redirect: '/account' });
  });

  it('does nothing on the login, where a 401 is part of the flow', async () => {
    authState.signedOut();
    const { router } = await renderApp('/login?redirect=/mods');
    await screen.findByRole('heading', { level: 1, name: 'Entrar' });
    const navigate = vi.spyOn(router, 'navigate');

    notifyUnauthorized();

    expect(navigate).not.toHaveBeenCalled();
    expect(router.state.location.search).toEqual({ redirect: '/mods' });
  });

  it('can redirect again after the first redirect finished', async () => {
    const { router } = await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: 'Mods' });

    authState.signedOut();
    notifyUnauthorized();
    await screen.findByRole('heading', { level: 1, name: 'Entrar' });
    // Signing in again (what the login screen does), then the session ends once more.
    authState.reset();
    await router.navigate({ href: '/activity' });
    await screen.findByRole('heading', { level: 1, name: 'Atividade' });

    authState.signedOut();
    notifyUnauthorized();

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ redirect: '/activity' });
    });
  });
});
