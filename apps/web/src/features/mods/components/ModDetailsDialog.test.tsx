import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { http, HttpResponse, makeErrorResponse, modsState, server } from '@/test/msw';
import { renderApp } from '@/test/render-app';

type User = ReturnType<typeof userEvent.setup>;

async function openDetails(user: User, path = '/mods', name = 'Example Library') {
  await renderApp(path);
  const trigger = await screen.findByRole('button', { name });
  await user.click(trigger);
  const dialog = await screen.findByRole('dialog', { name });
  return { trigger, dialog };
}

beforeEach(() => {
  modsState.reset();
});

describe('Mod details, from the Workshop tab', () => {
  it('opens on a click on the card and shows the whole description as plain text', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user);

    const view = within(dialog);
    expect(await view.findByText(/Shared code for the examples/)).toBeInTheDocument();
    expect(view.getByRole('heading', { name: 'Example Library', level: 2 })).toBeInTheDocument();
    expect(view.getByText(/1\.001 inscritos · atualizado/)).toBeInTheDocument();
    expect(view.getByText('Build 42')).toBeInTheDocument();
    expect(view.getByText('First point')).toBeInTheDocument();
    expect(dialog.textContent).not.toContain('[b]');
    expect(dialog.textContent).not.toContain('[list]');
    expect(dialog.textContent).not.toContain('banner.png');
    // Brackets that are not Steam tags stay, and HTML is text: no element came out of it.
    expect(view.getByText(/Not for \[B42\] only/)).toBeInTheDocument();
    expect(view.getByText(/<script>window.injected = true<\/script>/)).toBeInTheDocument();
    expect(dialog.querySelector('script')).toBeNull();
  });

  it('turns the addresses into links that open in another tab, and refuses the unsafe one', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user);

    const guide = await within(dialog).findByRole('link', { name: /the guide/ });
    expect(guide).toHaveAttribute('href', 'https://example.com/guide');
    expect(guide).toHaveAttribute('target', '_blank');
    expect(guide).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(within(dialog).getByRole('link', { name: /example\.com\/more/ })).toHaveAttribute(
      'href',
      'https://example.com/more',
    );
    expect(within(dialog).getByText(/not a link/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: /not a link/ })).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole('link', { name: 'Abrir Example Library na Steam, em outra aba' }),
    ).toHaveAttribute('href', 'https://steamcommunity.com/sharedfiles/filedetails/?id=1000000001');
  });

  it('opens with Enter on the focused card and closes with Esc, giving the focus back to the card', async () => {
    const user = userEvent.setup();
    await renderApp('/mods');
    const trigger = await screen.findByRole('button', { name: 'Example Vehicles' });

    trigger.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Example Vehicles' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it('keeps the actions of the card working without opening the details', async () => {
    const user = userEvent.setup();
    await renderApp('/mods');

    await user.click(await screen.findByRole('button', { name: 'Instalar Example Vehicle Pack' }));

    expect(
      await screen.findByRole('dialog', { name: 'Instalar Example Vehicle Pack' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Example Vehicle Pack' })).not.toBeInTheDocument();
  });

  it('installs from the details: the window of installation opens on top, and Esc goes back to the details', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user, '/mods', 'Example Vehicle Pack');

    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));
    const install = await screen.findByRole('dialog', { name: 'Instalar Example Vehicle Pack' });
    expect(install).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Instalar Example Vehicle Pack' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: 'Example Vehicle Pack' })).toBeInTheDocument();
  });

  it('lists what the mod requires, saying which is installed', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user, '/mods', 'Example Vehicle Pack');

    const required = await within(dialog).findByRole('region', { name: 'Itens que ele exige' });
    expect(within(required).getByText('Example Base')).toBeInTheDocument();
    expect(within(required).getByText('Não instalado')).toBeInTheDocument();
  });

  it('shows the state of an installed mod and offers no installation', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user);

    const state = await within(dialog).findByRole('region', { name: 'Situação no servidor' });
    expect(within(state).getByText('Carregado')).toBeInTheDocument();
    expect(within(state).getByText(/Posição na lista de mods: 1 de/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('says that the Steam did not answer and tries again', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/mods/workshop/1000000001', () =>
        HttpResponse.json(makeErrorResponse({ code: 'STEAM_UNAVAILABLE' }), { status: 502 }),
      ),
    );
    const { dialog } = await openDetails(user);

    expect(await within(dialog).findByText(/A Steam não respondeu/)).toBeInTheDocument();
    // What the Painel knows about the mod is still there.
    expect(
      within(dialog).getByRole('region', { name: 'Situação no servidor' }),
    ).toBeInTheDocument();

    server.resetHandlers();
    await user.click(within(dialog).getByRole('button', { name: 'Tentar de novo' }));
    expect(await within(dialog).findByText(/Shared code for the examples/)).toBeInTheDocument();
  });

  it('says that the item is gone from the Workshop', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/mods/workshop/1000000001', () =>
        HttpResponse.json(
          makeErrorResponse({
            code: 'WORKSHOP_ITEM_NOT_FOUND',
            details: { reason: 'unavailable' },
          }),
          { status: 404 },
        ),
      ),
    );
    const { dialog } = await openDetails(user);

    expect(await within(dialog).findByText(/não está mais disponível/)).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user);
    await within(dialog).findByText(/Shared code for the examples/);

    expect(await axe(dialog)).toHaveNoViolations();
  });

  it('has no accessibility violations while it loads or fails', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/mods/workshop/1000000001', () =>
        HttpResponse.json(makeErrorResponse({ code: 'STEAM_UNAVAILABLE' }), { status: 502 }),
      ),
    );
    const { dialog } = await openDetails(user);
    await within(dialog).findByText(/A Steam não respondeu/);

    expect(await axe(dialog)).toHaveNoViolations();
  });
});

describe('Mod details, from the Instalados tab', () => {
  it('opens on a click on the row, with the state, the description and no installation', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user, '/mods?tab=installed', 'Example Vehicles');

    const view = within(dialog);
    expect(await view.findByText(/Synthetic description of Example Vehicles/)).toBeInTheDocument();
    expect(view.getByText('Não carregou')).toBeInTheDocument();
    expect(view.getByText(/Posição na lista de mods: 2 de/)).toBeInTheDocument();
    expect(view.queryByRole('button', { name: 'Instalar' })).not.toBeInTheDocument();
  });

  it('keeps the link and the remove button of the row working', async () => {
    const user = userEvent.setup();
    await renderApp('/mods?tab=installed');

    await user.click(await screen.findByRole('button', { name: 'Remover Example Vehicles' }));

    expect(await screen.findByRole('dialog', { name: /Remover/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Example Vehicles' })).not.toBeInTheDocument();
  });

  it('gives the focus back to the row when it closes', async () => {
    const user = userEvent.setup();
    const { trigger } = await openDetails(user, '/mods?tab=installed', 'Example Vehicles');

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it('has no accessibility violations', async () => {
    const user = userEvent.setup();
    const { dialog } = await openDetails(user, '/mods?tab=installed', 'Example Vehicles');
    await within(dialog).findByText(/Synthetic description of Example Vehicles/);

    expect(await axe(dialog)).toHaveNoViolations();
  });
});
