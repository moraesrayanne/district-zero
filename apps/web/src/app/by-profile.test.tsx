import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { installMatchMedia, setViewportWidth } from '@/test/match-media';
import { authState, modsState } from '@/test/msw';
import { renderApp } from '@/test/render-app';

import { NO_ACCESS_MESSAGE } from './guards/AdminOnly';

type SessionState = Parameters<typeof authState.set>[0];

const OPERATOR: SessionState = {
  state: 'active',
  user: { id: 7, username: 'irmao', role: 'operator' },
};
const ADMIN: SessionState = {
  state: 'active',
  user: { id: 1, username: 'ray', role: 'admin' },
};

const READ_ONLY_MODS = 'Seu perfil só pode ver os mods';
const READ_ONLY_WORLD = 'Seu perfil só pode ver o Mundo';

async function open(path: string, session: SessionState) {
  authState.set(session);
  return renderApp(path);
}

async function openAsOperator(path: string) {
  const view = await open(path, OPERATOR);
  return view;
}

function menu() {
  return within(screen.getByRole('navigation', { name: 'Principal' }));
}

afterEach(() => {
  cleanup();
  installMatchMedia(1280);
  modsState.reset();
});

describe('the menu by profile', () => {
  it('leaves Backups and Log out of the menu of the Operador', async () => {
    await openAsOperator('/');

    await screen.findByText('Operador');
    expect(menu().getByRole('link', { name: 'Painel' })).toBeInTheDocument();
    for (const name of ['Mods', 'Mundo', 'Atividade']) {
      expect(menu().getByRole('link', { name })).toBeInTheDocument();
    }
    expect(menu().queryByRole('link', { name: 'Backups' })).not.toBeInTheDocument();
    expect(menu().queryByRole('link', { name: 'Log' })).not.toBeInTheDocument();
  });

  it('shows the whole menu to the Administrador, with the name of the profile', async () => {
    await open('/', ADMIN);

    await screen.findByText('Administrador');
    expect(menu().getByRole('link', { name: 'Backups' })).toBeInTheDocument();
    expect(menu().getByRole('link', { name: 'Log' })).toBeInTheDocument();
  });

  it('names the profile on the Conta screen', async () => {
    await openAsOperator('/account');

    expect(await screen.findByText('irmao · Operador')).toBeInTheDocument();
  });
});

describe('the areas of the Administrador', () => {
  it.each([
    ['/backups', 'Backups'],
    ['/log', 'Log'],
  ])('tells the Operador on %s that the profile has no access', async (path) => {
    const user = userEvent.setup();
    const { router } = await openAsOperator(path);

    expect(
      await screen.findByRole('heading', { level: 1, name: NO_ACCESS_MESSAGE }),
    ).toBeInTheDocument();
    expect(screen.getByText(/só do perfil Administrador/)).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Ir para o Painel' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
  });

  it.each([
    ['/backups', 'Backups'],
    ['/log', 'Log do servidor'],
  ])('opens %s for the Administrador', async (path, title) => {
    await open(path, ADMIN);

    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.queryByText(NO_ACCESS_MESSAGE)).not.toBeInTheDocument();
  });
});

describe('Mods by profile', () => {
  it('lets the Operador read the list, with no way to remove', async () => {
    await openAsOperator('/mods?tab=installed');

    expect(await screen.findByText(READ_ONLY_MODS)).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Mods instalados' });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Remover / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Mapa em uso/ })).not.toBeInTheDocument();
  });

  it('lets the Operador browse the Workshop, with no way to install', async () => {
    await openAsOperator('/mods?tab=workshop');

    expect(await screen.findByText(READ_ONLY_MODS)).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Mods da Workshop' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Instalar / })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Workshop ID/i })).not.toBeInTheDocument();
  });

  it('opens the details of a mod for the Operador, without the install button', async () => {
    const user = userEvent.setup();
    await openAsOperator('/mods?tab=workshop');
    await screen.findByText(READ_ONLY_MODS);

    await user.click(await screen.findByRole('button', { name: 'Example Vehicle Pack' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('shows the Administrador the buttons and no explanation', async () => {
    await open('/mods?tab=installed', ADMIN);

    expect(await screen.findAllByRole('button', { name: /^Remover / })).not.toHaveLength(0);
    expect(screen.queryByText(READ_ONLY_MODS)).not.toBeInTheDocument();
  });
});

describe('Mundo by profile', () => {
  it('shows the options to the Operador in fields that cannot change', async () => {
    await openAsOperator('/world');

    expect(await screen.findByText(READ_ONLY_WORLD)).toBeInTheDocument();
    await screen.findAllByRole('combobox');
    const fields = document.querySelectorAll<HTMLElement>(
      '[data-setting] :is(input, button[role="combobox"], button[role="switch"])',
    );
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) {
      expect(field.matches(':disabled') || field.hasAttribute('readonly')).toBe(true);
    }
    expect(screen.queryByRole('button', { name: /^Restaurar padrão/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revisar e salvar' })).not.toBeInTheDocument();
  });

  it('leaves the fields open for the Administrador', async () => {
    await open('/world', ADMIN);

    await screen.findByText('Tudo salvo.', { exact: false });
    expect(screen.queryByText(READ_ONLY_WORLD)).not.toBeInTheDocument();
    for (const field of screen.getAllByRole('combobox')) expect(field).toBeEnabled();
  });
});

describe('Painel by profile', () => {
  it('gives the Operador the state of the automatic shutdown and no control', async () => {
    await openAsOperator('/');

    await screen.findByText('Operador');
    const card = await screen.findByRole('region', { name: 'Desligamento automático' });
    expect(within(card).getByRole('status')).toHaveTextContent(/Ativo|Desliga|Pausado|Em espera/);
    expect(within(card).queryByRole('switch')).not.toBeInTheDocument();
    expect(within(card).queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  it('gives the Administrador the controls of the automatic shutdown', async () => {
    await open('/', ADMIN);

    const card = await screen.findByRole('region', { name: 'Desligamento automático' });
    expect(await within(card).findByRole('switch')).toBeInTheDocument();
    expect(within(card).getByRole('spinbutton')).toBeInTheDocument();
  });
});

describe('accessibility of what changes for the Operador', () => {
  describe.each([
    ['a computer', 1280],
    ['a phone', 390],
  ])('on %s', (_name, width) => {
    it.each([
      ['/', 'Operador'],
      ['/mods', READ_ONLY_MODS],
      ['/world', READ_ONLY_WORLD],
      ['/backups', NO_ACCESS_MESSAGE],
    ])('has no violation on %s', async (path, marker) => {
      installMatchMedia(width);
      setViewportWidth(width);
      const { container } = await openAsOperator(path);

      await screen.findAllByRole('heading', { level: 1 });
      if (width > 768) await screen.findAllByText(marker);
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});
