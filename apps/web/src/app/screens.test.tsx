import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderApp } from '@/test/render-app';

describe('the screens of the menu', () => {
  it('lists the six areas, with no "Em breve" group', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.textContent)).toEqual([
      'Painel',
      'Mods',
      'Mundo',
      'Atividade',
      'Backups',
      'Log',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/mods',
      '/world',
      '/activity',
      '/backups',
      '/log',
    ]);
    expect(within(nav).queryByText('Em breve')).not.toBeInTheDocument();
  });

  it.each([
    ['/mods', 'Mods'],
    ['/world', 'Mundo'],
    ['/backups', 'Backups'],
    ['/log', 'Log do servidor'],
  ])('opens %s', async (path, title) => {
    const { router } = await renderApp(path);

    expect(router.state.location.pathname).toBe(path);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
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
