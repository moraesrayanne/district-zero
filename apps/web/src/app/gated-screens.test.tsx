import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '@/test/render-app';

// The production configuration: the screens outside the first version are closed.
beforeEach(() => {
  vi.stubEnv('VITE_SAMPLE_SCREENS', 'false');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('screens outside the first version, with the production configuration', () => {
  it.each(['/mods', '/world', '/world#time', '/account', '/backups', '/log'])(
    'sends %s back to the Painel without rendering it',
    async (path) => {
      const { router } = await renderApp(path);

      expect(router.state.location.pathname).toBe('/');
      expect(
        await screen.findByRole(
          'heading',
          { level: 1, name: 'Boas-vindas, sobrevivente.' },
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole('heading', { level: 1, name: 'Mods' })).not.toBeInTheDocument();
      for (const name of ['Mods', 'Mundo', 'Conta', 'Backups', 'Log do servidor']) {
        expect(screen.queryByRole('heading', { level: 1, name })).not.toBeInTheDocument();
      }
    },
  );

  it('leaves the menu with the screens that exist and moves the others to "Em breve"', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.textContent)).toEqual(['Painel', 'Atividade']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/activity']);

    const closed = ['Mods', 'Mundo', 'Backups', 'Log'].map((label) => {
      const item = within(nav).getByText(label).closest('[aria-disabled]');
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).not.toHaveAttribute('href');
      return label;
    });
    expect(closed).toEqual(['Mods', 'Mundo', 'Backups', 'Log']);
  });

  it('does not lead to the account from the footer of the menu', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const footer = nav.closest('aside');

    expect(footer).not.toBeNull();
    expect(
      within(footer as HTMLElement).queryByRole('link', { name: /Conta|admin/ }),
    ).not.toBeInTheDocument();
    expect(within(footer as HTMLElement).getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('leads only to the Atividade from the shortcuts of the Painel', async () => {
    await renderApp('/');

    const shortcuts = await screen.findByRole('navigation', { name: 'Atalhos' });

    expect(
      within(shortcuts)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/activity']);
    for (const title of ['Mods', 'Mundo']) {
      expect(within(shortcuts).getByText(title).closest('[aria-disabled]')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    }
  });
});

describe('screens outside the first version, in development', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_SAMPLE_SCREENS', 'true');
  });

  it('opens them from the menu and the shortcuts', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const hrefs = within(nav)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(['/', '/mods', '/world', '/activity', '/backups', '/log']);
    expect(screen.getByRole('link', { name: /Administrador/ })).toHaveAttribute('href', '/account');

    const shortcuts = await screen.findByRole('navigation', { name: 'Atalhos' });
    expect(within(shortcuts).getAllByRole('link')).toHaveLength(3);
  });
});
