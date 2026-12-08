import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionSource } from '@/app/guards/session';
import { axe } from '@/test/axe';
import { installMatchMedia } from '@/test/match-media';
import { renderApp } from '@/test/render-app';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
  installMatchMedia(390);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MobileHeader and AccountSheet', () => {
  it('shows the logo, the name and the avatar of the person', async () => {
    await renderApp('/');

    const header = screen.getByRole('banner');
    expect(header).toHaveTextContent('District Zero');
    expect(await screen.findByRole('button', { name: 'Conta de admin' })).toHaveTextContent('A');
  });

  it('opens the account sheet and closes it with Cancelar', async () => {
    const user = userEvent.setup();
    await renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Conta de admin' }));

    const sheet = await screen.findByRole('dialog', { name: 'Sua conta' });
    expect(sheet).toHaveTextContent('admin');
    expect(sheet).toHaveTextContent('Senha, 2FA e sessões ficam em Conta, no computador.');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('signs out from the sheet and goes to the login', async () => {
    const user = userEvent.setup();
    const signOut = vi.fn(() => Promise.resolve());
    const session: SessionSource = { get: () => Promise.resolve({ username: 'admin' }), signOut };
    const { router } = await renderApp('/', { session });

    await user.click(await screen.findByRole('button', { name: 'Conta de admin' }));
    await user.click(await screen.findByRole('button', { name: 'Sair' }));

    expect(signOut).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
  });

  it('has no accessibility violations with the sheet open', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'Conta de admin' }));

    expect(
      await axe(await screen.findByRole('dialog', { name: 'Sua conta' })),
    ).toHaveNoViolations();
  });
});
