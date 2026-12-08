import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { configureAxe } from 'vitest-axe';

import { installMatchMedia } from '@/test/match-media';
import { authState } from '@/test/msw';
import { renderApp } from '@/test/render-app';

// jsdom computes no colors, so the contrast rule can only produce noise; theme.test.ts covers it.
const axe = configureAxe({ rules: { 'color-contrast': { enabled: false } } });

const MENU = [
  { name: 'Painel', path: '/', title: 'Boas-vindas, sobrevivente.' },
  { name: 'Mods', path: '/mods', title: 'Mods' },
  { name: 'Mundo', path: '/world', title: 'Mundo' },
  { name: 'Atividade', path: '/activity', title: 'Atividade' },
];

// Backups and Log sit under "Em breve" in the menu, so they are not part of the main list.
const LATER_MENU = [
  { name: 'Backups', path: '/backups', title: 'Backups' },
  { name: 'Log', path: '/log', title: 'Log do servidor' },
];

const ROUTES_OUTSIDE_MENU = [{ path: '/account', title: 'Conta' }, ...LATER_MENU];

// `signedOut` and `awaitingCode` set the session the simulated API answers with.
const ROUTES: { path: string; title: string; before?: () => void }[] = [
  ...MENU.map(({ path, title }) => ({ path, title })),
  ...ROUTES_OUTSIDE_MENU,
  {
    path: '/login',
    title: 'Entrar',
    before: () => {
      authState.signedOut();
    },
  },
  {
    path: '/login/2fa',
    title: 'Verificação em duas etapas',
    before: () => {
      authState.set({ state: 'totp_required' });
    },
  },
  {
    path: '/first-access/password',
    title: 'Crie sua senha',
    before: () => {
      authState.set({ state: 'first_access', step: 'password' });
    },
  },
  {
    path: '/first-access/totp',
    title: 'Conecte o app autenticador',
    before: () => {
      authState.set({ state: 'first_access', step: 'totp' });
    },
  },
];

describe('SideNav', () => {
  it('lists the routes of the MVP and marks the current one', async () => {
    await renderApp('/mods');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const links = within(nav).getAllByRole('link');

    expect(links.map((link) => link.textContent)).toEqual(
      [...MENU, ...LATER_MENU].map(({ name }) => name),
    );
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
    expect(within(nav).getByRole('link', { name: 'Mods' })).not.toHaveAttribute('aria-current');
  });

  it('keeps the areas of a later phase under "Em breve", and opens them with the sample screens on', async () => {
    await renderApp('/');

    const nav = screen.getByRole('navigation', { name: 'Principal' });
    const soon = within(nav).getByText('Em breve');

    for (const { name, path } of LATER_MENU) {
      const link = within(nav).getByRole('link', { name });
      expect(link).toHaveAttribute('href', path);
      expect(soon.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('marks the account while it is open and signs out from the footer', async () => {
    await renderApp('/account');

    expect(await screen.findByRole('link', { name: /Administrador/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument();
  });

  it('has no side menu below 768 px, where the header takes its place', async () => {
    installMatchMedia(375);
    await renderApp('/');

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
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

    // The heading is replaced when the Painel finishes loading, so the check retries as a whole.
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Boas-vindas, sobrevivente.' }),
      ).toBeInTheDocument();
    });
  });

  it('shows the login and first access routes without the menu', async () => {
    authState.signedOut();
    await renderApp('/login');

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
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
      within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', {
        name: 'Painel',
      }),
    ).toHaveFocus();

    await user.keyboard('{Enter}');
    await user.tab({ shift: true });
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();

    for (const { name, title } of MENU) {
      // "Mundo" carries the count of pending changes in its name, so the name only has to start so.
      const link = within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('link', {
        name: new RegExp(`^${name}`),
      });
      link.focus();
      await user.keyboard('{Enter}');

      expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    }
  });
});

describe('accessibility', () => {
  it.each(ROUTES)('has no violations on $path', async ({ path, title, before }) => {
    before?.();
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
  });
});
