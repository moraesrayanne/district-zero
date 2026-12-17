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
  it.each(['/log'])('sends %s back to the Painel without rendering it', async (path) => {
    const { router } = await renderApp(path);

    expect(router.state.location.pathname).toBe('/');
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Boas-vindas, sobrevivente.' },
        { timeout: 4000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Log do servidor' }),
    ).not.toBeInTheDocument();
  });

  it('leaves the menu with the screens that exist and moves the others to "Em breve"', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.textContent)).toEqual([
      'Painel',
      'Mods',
      'Mundo',
      'Atividade',
      'Backups',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/mods',
      '/world',
      '/activity',
      '/backups',
    ]);

    const closed = ['Log'].map((label) => {
      const item = within(nav).getByText(label).closest('[aria-disabled]');
      expect(item).toHaveAttribute('aria-disabled', 'true');
      expect(item).not.toHaveAttribute('href');
      return label;
    });
    expect(closed).toEqual(['Log']);
  });

  it('opens the Backups screen, which reads the list from the API', async () => {
    const { router } = await renderApp('/backups');

    expect(router.state.location.pathname).toBe('/backups');
    expect(await screen.findByRole('heading', { level: 1, name: 'Backups' })).toBeInTheDocument();
  });

  it('opens the Mods screen, which is part of the first version', async () => {
    const { router } = await renderApp('/mods');

    expect(router.state.location.pathname).toBe('/mods');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
  });

  it('leads to the account from the footer of the menu', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const footer = nav.closest('aside');

    expect(footer).not.toBeNull();
    expect(
      within(footer as HTMLElement).getByRole('link', { name: /Administrador/ }),
    ).toHaveAttribute('href', '/account');
    expect(within(footer as HTMLElement).getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('opens the Mundo screen, which reads the options from the API', async () => {
    const { router } = await renderApp('/world');

    expect(router.state.location.pathname).toBe('/world');
    expect(await screen.findByRole('heading', { level: 1, name: 'Mundo' })).toBeInTheDocument();
  });

  it('leads to the Mods, the Mundo and the Atividade from the shortcuts of the Painel', async () => {
    await renderApp('/');

    const shortcuts = await screen.findByRole('navigation', { name: 'Atalhos' });

    expect(
      within(shortcuts)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/mods', '/world', '/activity']);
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
