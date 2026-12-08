import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { authState, CODES, mockServerEvents, spyOnLogout, USERS } from '@/test/msw';
import { renderApp } from '@/test/render-app';

// The Painel runs on sample data and opens no stream; these tests are about the real thing, so the
// switch goes off. /mods is used because the Painel would then ask the API for its state.
vi.mock('@/features/dashboard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/dashboard')>()),
  DASHBOARD_MOCK: false,
}));

describe('the stream of events', () => {
  it('stays closed on the login screen and opens after the right code', async () => {
    const user = userEvent.setup();
    const events = mockServerEvents();
    authState.signedOut();
    await renderApp('/mods');

    await user.type(await screen.findByLabelText('Usuário'), USERS.withCode);
    await user.type(screen.getByLabelText('Senha'), 'a-good-passphrase');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });
    expect(events.connections).toBe(0);

    await user.type(screen.getByLabelText('Código de 6 dígitos'), CODES.right);
    await user.click(screen.getByRole('button', { name: 'Verificar' }));

    await screen.findByRole('heading', { level: 1, name: 'Mods' });
    await events.waitForConnection();
    expect(events.connections).toBe(1);
  });

  it('opens with an active session', async () => {
    const events = mockServerEvents();
    await renderApp('/mods');

    await events.waitForConnection();
    expect(events.connections).toBe(1);
  });
});

describe('sign out', () => {
  it('calls the API, closes the stream, empties the cache and goes to the login', async () => {
    const user = userEvent.setup();
    const events = mockServerEvents();
    const logout = spyOnLogout();
    const { router, queryClient } = await renderApp('/mods');
    await events.waitForConnection();
    queryClient.setQueryData(['teste'], { secret: true });

    await user.click(screen.getByRole('button', { name: 'Sair' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(logout).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(events.connections).toBe(0);
    });
    expect(queryClient.getQueryData(['teste'])).toBeUndefined();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('stays where it is, with a message, when the API cannot be reached', async () => {
    const user = userEvent.setup();
    const { server, http, HttpResponse } = await import('@/test/msw');
    server.use(http.post('/api/auth/logout', () => HttpResponse.error()));
    const { router } = await renderApp('/mods');

    await user.click(await screen.findByRole('button', { name: 'Sair' }));

    expect(await screen.findByText('Não foi possível sair')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/mods');
  });

  it('is on every screen of the signed-in area, on a computer and on a phone', async () => {
    const { installMatchMedia } = await import('@/test/match-media');
    for (const path of ['/', '/mods', '/world', '/activity', '/account']) {
      const view = await renderApp(path);
      expect(await screen.findByRole('button', { name: 'Sair' })).toBeInTheDocument();
      view.unmount();
    }

    installMatchMedia(375);
    const user = userEvent.setup();
    await renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Conta de admin' }));
    expect(await screen.findByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });
});
