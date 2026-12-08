import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { installMatchMedia } from '@/test/match-media';
import { spyOnLogout } from '@/test/msw';
import { renderApp } from '@/test/render-app';

describe('SideNav footer', () => {
  it('shows who is signed in, links to the account and signs out', async () => {
    const user = userEvent.setup();
    const logout = spyOnLogout();
    const { router } = await renderApp('/');

    const account = await screen.findByRole('link', { name: /Administrador/ });
    expect(account).toHaveTextContent('admin');
    expect(account).toHaveTextContent('Administrador');
    expect(account).toHaveAttribute('href', '/account');

    await user.click(screen.getByRole('button', { name: 'Sair' }));

    expect(logout).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('groups the later areas under "Em breve"', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });

    expect(within(nav).getByText('Em breve')).toBeInTheDocument();
    // The four main areas, then Backups and Log, which open with the sample screens on.
    expect(within(nav).getAllByRole('link')).toHaveLength(6);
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
