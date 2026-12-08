import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { MockModsRepository } from '../mock/repository';
import { getModsRepository } from '../repository';

import { ModsPage } from './ModsPage';

function sampleServer(): MockModsRepository {
  const repository = getModsRepository();
  if (!(repository instanceof MockModsRepository)) throw new Error('Expected the sample server');
  return repository;
}

async function renderPage() {
  const view = await renderWithProviders(<ModsPage />);
  await screen.findByRole('list', { name: 'Mods da Workshop' });
  return view;
}

async function openInstalled(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('tab', { name: /Instalados/ }));
  return screen.findByRole('table', { name: 'Mods instalados' });
}

beforeEach(() => {
  sampleServer().reset();
});

describe('ModsPage', () => {
  it('shows the Workshop first, with the count of installed mods on the other tab', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Workshop' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('tab', { name: /Instalados\s*12/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Instalar por ID' })).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters the Workshop by name and says when nothing matches', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.type(screen.getByRole('searchbox', { name: 'Buscar mods por nome' }), 'fast');
    const list = await screen.findByRole('list', { name: 'Mods da Workshop' });
    await waitFor(() => {
      expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    });

    await user.clear(screen.getByRole('searchbox', { name: 'Buscar mods por nome' }));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar mods por nome' }), 'zzzz');
    expect(await screen.findByText('Nenhum mod encontrado para "zzzz"')).toBeInTheDocument();
  });

  it('installs a mod with its missing dependency and lists it as waiting for the next start', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Instalar Autotsar Trailers' }));
    const dialog = await screen.findByRole('dialog', { name: 'Instalar Autotsar Trailers' });
    expect(within(dialog).getByLabelText("Instalar Tsar's Common Library junto")).toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    expect(await screen.findByText('Autotsar Trailers instalado')).toBeInTheDocument();
    expect(
      await screen.findByText(/Você instalou Autotsar Trailers e Tsar's Common Library\./),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('refuses to install without a Mod ID', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Instalar Autotsar Trailers' }));
    const dialog = await screen.findByRole('dialog', { name: 'Instalar Autotsar Trailers' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover autotsartrailers' }));

    expect(within(dialog).getByRole('button', { name: 'Instalar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('shows the mods that depend on the one being removed and asks for the password', async () => {
    const user = userEvent.setup();
    await renderPage();
    await openInstalled(user);

    await user.click(screen.getByRole('button', { name: 'Remover that DAMN Library' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remover that DAMN Library?' });

    expect(within(dialog).getByText('2 mods dependem dele')).toBeInTheDocument();
    expect(within(dialog).getByText("'86 Oshkosh P19A")).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Remover mod' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await user.type(within(dialog).getByLabelText('Confirme com sua senha'), 'sample-password');
    await user.click(within(dialog).getByRole('button', { name: 'Remover mod' }));

    expect(await screen.findByText('that DAMN Library removido')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Remover that DAMN Library' }),
      ).not.toBeInTheDocument();
    });
  });

  it('does not let a mod whose map is in use be removed', async () => {
    const user = userEvent.setup();
    await renderPage();
    await openInstalled(user);

    await user.click(
      screen.getByRole('button', {
        name: 'Mapa em uso: Project RV Interior não pode ser removido',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Project RV Interior não pode ser removido',
    });

    expect(within(dialog).getAllByText('map_distanciado').length).toBeGreaterThan(0);
    expect(within(dialog).getByRole('button', { name: 'Entendi' })).toHaveFocus();
    expect(within(dialog).queryByLabelText('Confirme com sua senha')).not.toBeInTheDocument();
  });

  it('says so when the Steam Workshop is not answering, and tries again', async () => {
    const user = userEvent.setup();
    sampleServer().setSteamDown(true);
    await renderWithProviders(<ModsPage />);

    expect(await screen.findByText('A Steam Workshop não está respondendo')).toBeInTheDocument();

    sampleServer().setSteamDown(false);
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('list', { name: 'Mods da Workshop' })).toBeInTheDocument();
  });
});
