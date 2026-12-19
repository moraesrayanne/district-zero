import { screen } from '@testing-library/react';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { notifyUnauthorized } from '@/shared/api/unauthorized';
import { authState } from '@/test/msw';
import { renderApp } from '@/test/render-app';

describe('requireSession, by what the API says about the session', () => {
  it('sends a session that waits for the code to /login/2fa, keeping the address', async () => {
    authState.set({ state: 'totp_required' });
    const { router } = await renderApp('/mods?tab=installed');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login/2fa');
    expect(router.state.location.search).toMatchObject({ redirect: '/mods?tab=installed' });
  });

  it('sends a first access to the step the API says, keeping the address', async () => {
    authState.set({ state: 'first_access', step: 'totp' });
    const { router } = await renderApp('/mods');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conecte o app autenticador' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/first-access/totp');
    expect(router.state.location.search).toMatchObject({ redirect: '/mods' });
  });

  it('marks the login with "expired" when the API says the session ended', async () => {
    authState.set({ state: 'anonymous', reason: 'expired' });
    const { router } = await renderApp('/activity');

    await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' });
    expect(router.state.location.search).toEqual({ redirect: '/activity', reason: 'expired' });
  });

  it('lets an active session in without asking again within 30 seconds', async () => {
    const { router } = await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: 'Mods' });
    authState.signedOut();

    await router.navigate({ to: '/activity' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Atividade' })).toBeInTheDocument();
  });
});

describe('the login screens, by what the API says about the session', () => {
  it('sends an active session away from /login, to the redirect', async () => {
    const { router } = await renderApp('/login?redirect=/activity');

    expect(await screen.findByRole('heading', { level: 1, name: 'Atividade' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/activity');
  });

  it('sends an active session away from /login to the Painel when there is no redirect', async () => {
    await renderApp('/login');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Boas-vindas, sobrevivente.' }),
    ).toBeInTheDocument();
  });

  it('keeps /login open while the API waits for the code, so "Voltar" works', async () => {
    authState.set({ state: 'totp_required' });
    await renderApp('/login');

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
  });

  it('sends /login/2fa without a session to the login with the notice, once the 10 minutes ran out', async () => {
    authState.set({ state: 'anonymous', reason: 'expired' });
    const { router } = await renderApp('/login/2fa?redirect=/mods');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toEqual({ redirect: '/mods', reason: 'expired' });
  });

  it('sends /login/2fa without a session to the plain login', async () => {
    authState.signedOut();
    const { router } = await renderApp('/login/2fa');

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('sends /login/2fa with an active session to where the person was going', async () => {
    await renderApp('/login/2fa?redirect=/activity');

    expect(await screen.findByRole('heading', { level: 1, name: 'Atividade' })).toBeInTheDocument();
  });
});

describe('401 SESSION_EXPIRED from a query', () => {
  it('goes to the login with the notice and the address', async () => {
    const { router } = await renderApp('/mods');
    await screen.findByRole('heading', { level: 1, name: 'Mods' });

    authState.set({ state: 'anonymous', reason: 'expired' });
    notifyUnauthorized({ expired: true });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' }),
    ).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ redirect: '/mods', reason: 'expired' });
  });
});

describe('the provisional session', () => {
  it('is gone: the real source is the only one', () => {
    expect(existsSync(join(import.meta.dirname, 'session-stub.ts'))).toBe(false);
  });
});
