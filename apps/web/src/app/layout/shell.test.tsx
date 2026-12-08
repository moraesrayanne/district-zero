import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionSource } from '@/app/guards/session';
import { installMatchMedia } from '@/test/match-media';
import { renderApp } from '@/test/render-app';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SideNav footer', () => {
  it('shows who is signed in, links to the account and signs out', async () => {
    const user = userEvent.setup();
    const signOut = vi.fn(() => Promise.resolve());
    const session: SessionSource = { get: () => Promise.resolve({ username: 'admin' }), signOut };
    const { router } = await renderApp('/', { session });

    const account = await screen.findByRole('link', { name: /Conta e 2FA/ });
    expect(account).toHaveTextContent('admin');
    expect(account).toHaveAttribute('href', '/account');

    await user.click(screen.getByRole('button', { name: 'Sair' }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('groups the later areas under "Em breve"', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });

    expect(within(nav).getByText('Em breve')).toBeInTheDocument();
    expect(within(nav).getAllByRole('link')).toHaveLength(4);
  });
});

describe('shell on a phone', () => {
  it('has the footer slot only below 768 px', async () => {
    installMatchMedia(375);
    const { container, unmount } = await renderApp('/');
    expect(container.querySelector('[data-slot="shell-footer"]')).toBeInTheDocument();
    unmount();

    installMatchMedia(1280);
    const desktop = await renderApp('/');
    expect(desktop.container.querySelector('[data-slot="shell-footer"]')).not.toBeInTheDocument();
  });
});
