import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureAxe } from 'vitest-axe';

import { renderApp } from '@/test/render-app';

// jsdom computes no colors, so the contrast rule can only produce noise; theme.test.ts covers it.
const axe = configureAxe({ rules: { 'color-contrast': { enabled: false } } });

const MENU = [
  { name: 'Painel', path: '/', title: 'Painel' },
  { name: 'Mods', path: '/mods', title: 'Mods' },
  { name: 'Atividade', path: '/activity', title: 'Atividade' },
  { name: 'Conta', path: '/account', title: 'Conta' },
];

const ROUTES = [
  ...MENU.map(({ path, title }) => ({ path, title })),
  { path: '/login', title: 'Entrar' },
  { path: '/login/2fa', title: 'Verificação em duas etapas' },
  { path: '/first-access/password', title: 'Primeiro acesso' },
];

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SideNav', () => {
  it('lists the routes of the MVP and marks the current one', async () => {
    await renderApp('/mods');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.textContent)).toEqual(MENU.map(({ name }) => name));
    expect(within(nav).getByRole('link', { name: 'Mods' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Painel' })).not.toHaveAttribute('aria-current');
  });

  it('marks the Painel only on "/"', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });

    expect(within(nav).getByRole('link', { name: 'Painel' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Conta' })).not.toHaveAttribute('aria-current');
  });

  it('hides the desktop-only areas below 768 px with CSS only', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const hiddenOnPhone = within(nav)
      .getAllByRole('listitem')
      .filter((item) => item.classList.contains('max-md:hidden'))
      .map((item) => item.textContent);

    expect(hiddenOnPhone).toEqual(['Mods', 'Atividade', 'Conta']);
  });
});

describe('navigation', () => {
  it('changes the document title and moves the focus to the heading', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    expect(document.title).toBe('Painel · District Zero');

    await user.click(screen.getByRole('link', { name: 'Atividade' }));

    const heading = await screen.findByRole('heading', { level: 1, name: 'Atividade' });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(document.title).toBe('Atividade · District Zero');
  });

  it('does not take the focus on the first load', async () => {
    await renderApp('/mods');

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).not.toHaveFocus();
  });

  it('shows the not found page inside the layout, with a way back to the Painel', async () => {
    const user = userEvent.setup();
    await renderApp('/nao-existe');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Página não encontrada' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(document.title).toBe('Página não encontrada · District Zero');

    await user.click(screen.getByRole('link', { name: 'Voltar ao Painel' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Painel' })).toBeInTheDocument();
  });

  it('shows the login and first access routes without the menu', async () => {
    await renderApp('/login');

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('shows the step of the first access', async () => {
    await renderApp('/first-access/two-factor');

    expect(await screen.findByText(/etapa: two-factor/)).toBeInTheDocument();
  });
});

describe('keyboard', () => {
  it('goes from the skip link to the content and through the menu to every route', async () => {
    const user = userEvent.setup();
    await renderApp('/');

    await user.tab();
    const skipLink = screen.getByRole('link', { name: 'Pular para o conteúdo' });
    expect(skipLink).toHaveFocus();

    await user.tab();
    expect(
      within(screen.getByRole('navigation')).getByRole('link', { name: 'Painel' }),
    ).toHaveFocus();

    await user.keyboard('{Enter}');
    await user.tab({ shift: true });
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();

    for (const { name, title } of MENU) {
      const link = within(screen.getByRole('navigation')).getByRole('link', { name });
      link.focus();
      await user.keyboard('{Enter}');

      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    }
  });
});

describe('accessibility', () => {
  it.each(ROUTES)('has no violations on $path', async ({ path, title }) => {
    const { container } = await renderApp(path);
    await screen.findByRole('heading', { level: 1, name: title });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no violations on the not found page', async () => {
    const { container } = await renderApp('/nao-existe');
    await screen.findByRole('heading', { level: 1, name: 'Página não encontrada' });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('labels the landmarks', async () => {
    await renderApp('/');

    expect(screen.getByRole('navigation', { name: 'Principal' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Alertas' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Ações do servidor' })).toBeInTheDocument();
  });
});
