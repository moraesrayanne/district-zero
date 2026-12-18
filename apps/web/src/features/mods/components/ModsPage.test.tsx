import type { RemovalCheckResponse } from '@dz/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { handleServerEvent } from '@/app/server-events';
import { axe } from '@/test/axe';
import {
  BAD_PASSWORD_SUFFIX,
  http,
  HttpResponse,
  INSTALLED_MODS,
  makeErrorResponse,
  modsState,
  server,
} from '@/test/msw';
import { renderApp } from '@/test/render-app';

const PASSWORD = 'synthetic-password';

type User = ReturnType<typeof userEvent.setup>;

async function openInstalled(path = '/mods?tab=installed') {
  const view = await renderApp(path);
  const list = await screen.findByRole('list', { name: 'Mods instalados' });
  return { ...view, list };
}

function row(name: string) {
  const item = screen.getByText(name).closest('li');
  if (!item) throw new Error(`No row for ${name}`);
  return within(item);
}

async function openRemoval(user: User, name: string) {
  await user.click(screen.getByRole('button', { name: `Remover ${name}` }));
  return screen.findByRole('dialog');
}

async function confirmRemoval(user: User, dialog: HTMLElement, password = PASSWORD) {
  await user.click(within(dialog).getByRole('checkbox', { name: 'Li o aviso' }));
  await user.type(within(dialog).getByLabelText('Sua senha'), password);
  await user.click(within(dialog).getByRole('button', { name: 'Remover mod' }));
}

function free(overrides: Partial<RemovalCheckResponse> = {}) {
  modsState.setRemovalCheck(overrides);
}

beforeEach(() => {
  modsState.reset();
});

describe('Mods screen, Instalados tab', () => {
  it('opens on the tab named in the address and writes the tab it changes to', async () => {
    const user = userEvent.setup();
    const { router } = await openInstalled();

    expect(screen.getByRole('tab', { name: /Instalados/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    await user.click(screen.getByRole('tab', { name: 'Workshop' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ tab: 'workshop' });
    });
  });

  it('opens on the Workshop for an address without a tab or with an unknown one', async () => {
    await renderApp('/mods?tab=nonsense');

    expect(await screen.findByRole('tab', { name: 'Workshop' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('shows each situation with icon and text, and the waiting mod without a Remover button', async () => {
    await openInstalled();

    expect(row('Example Library').getByText('Carregado')).toBeInTheDocument();
    expect(row('Example Vehicles').getByText('Não carregou')).toBeInTheDocument();
    expect(row('Example Radio').getByText('Não conferido')).toBeInTheDocument();
    const waiting = row('Example Town');
    expect(waiting.getByText('Será baixado ao ligar')).toBeInTheDocument();
    expect(waiting.getByText('Instalação pendente')).toBeInTheDocument();
    // Only the title, that opens the details, is a button: nothing removes it while it waits.
    expect(waiting.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Example Town',
    ]);
    expect(waiting.getByRole('link', { name: 'Mudanças pendentes' })).toHaveAttribute('href', '/');
    expect(
      row('Example Library').getByRole('button', { name: 'Remover Example Library' }),
    ).toBeVisible();
    expect(screen.getByRole('tab', { name: /Instalados\s*4/ })).toBeInTheDocument();
  });

  it('links the Workshop ID to the Steam page in a new tab, and the image has the name as text', async () => {
    modsState.setInstalled({
      items: [
        {
          ...INSTALLED_MODS.items[0]!,
          previewUrl: 'https://images.steamusercontent.com/synthetic.png',
        },
      ],
      withoutItem: [],
      warnings: [],
    });
    await openInstalled();

    const link = screen.getByRole('link', { name: /1000000001/ });
    expect(link).toHaveAttribute(
      'href',
      'https://steamcommunity.com/sharedfiles/filedetails/?id=1000000001',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    const image = screen.getByRole('img', { name: 'Example Library' });
    expect(image).toHaveAttribute('src', 'https://images.steamusercontent.com/synthetic.png');
    fireEvent.error(image);
    expect(screen.queryByRole('img', { name: 'Example Library' })).not.toBeInTheDocument();
  });

  it('lists the Mod IDs, the maps and the warnings of each mod', async () => {
    const [first] = INSTALLED_MODS.items;
    modsState.setInstalled({
      items: [{ ...first!, maps: ['example_map'], modIds: ['ExampleLibrary', 'ExampleExtra'] }],
      withoutItem: [],
      warnings: [
        { code: 'missing_dependency', workshopId: '1000000001', modId: 'ExampleBase' },
        { code: 'mod_id_not_in_item', workshopId: '1000000001', modId: 'ExampleGone' },
        { code: 'duplicated_mod_id', workshopId: '1000000001', modId: 'ExampleExtra' },
        { code: 'missing_dependency', workshopId: '9999999999', modId: 'OtherMod' },
      ],
    });
    await openInstalled();

    const card = row('Example Library');
    expect(card.getByText('ExampleExtra', { selector: 'span' })).toBeInTheDocument();
    expect(card.getByText('example_map')).toBeInTheDocument();
    expect(
      card.getByText('Precisa do Mod ID ExampleBase, que não está instalado.'),
    ).toBeInTheDocument();
    expect(card.getByText(/ExampleGone está na lista do servidor/)).toBeInTheDocument();
    expect(card.getByText(/ExampleExtra aparece mais de uma vez/)).toBeInTheDocument();
    expect(screen.queryByText(/OtherMod/)).not.toBeInTheDocument();
  });

  it('puts the Mod IDs without an item apart, with no Remover and the way out by SSH', async () => {
    modsState.setInstalled({ ...INSTALLED_MODS, withoutItem: ['ExampleOrphan'] });
    await openInstalled();

    const group = screen.getByRole('region', { name: 'Sem item da Workshop' });
    expect(within(group).getByText('ExampleOrphan')).toBeInTheDocument();
    expect(within(group).getByText(/SSH/)).toBeInTheDocument();
    expect(within(group).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says so when no mod is installed, and the action leads to the Workshop tab', async () => {
    const user = userEvent.setup();
    modsState.setInstalled({ items: [], withoutItem: [], warnings: [] });
    const { router } = await renderApp('/mods?tab=installed');

    expect(await screen.findByText('Nenhum mod instalado')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Procurar na Workshop' }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ tab: 'workshop' });
    });
  });

  it('says what went wrong when the list does not load, and tries again', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/mods', () =>
        HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 503 }),
      ),
    );
    await renderApp('/mods?tab=installed');

    expect(
      await screen.findByText('Não foi possível carregar os mods instalados'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Algo deu errado do nosso lado. Tente de novo em instantes.'),
    ).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('list', { name: 'Mods instalados' })).toBeInTheDocument();
  });

  it('tells which mods just stopped loading and reads the list again when a start was checked', async () => {
    const { queryClient } = await openInstalled();
    expect(row('Example Radio').getByText('Não conferido')).toBeInTheDocument();

    modsState.setInstalled({
      ...INSTALLED_MODS,
      items: INSTALLED_MODS.items.map((mod) =>
        mod.workshopId === '1000000004' ? { ...mod, status: 'not_loaded' as const } : mod,
      ),
    });
    act(() => {
      handleServerEvent(
        {
          type: 'mods.status',
          data: { checkedAt: '2026-12-08T10:00:00.000Z', newlyFailed: ['ExampleRadio'] },
        },
        queryClient,
      );
    });

    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText('Um mod novo não carregou')).toBeInTheDocument();
    expect(within(banner).getByText(/ExampleRadio/)).toBeInTheDocument();
    await waitFor(() => {
      expect(row('Example Radio').getByText('Não carregou')).toBeInTheDocument();
    });
  });

  it('reads the list again when the pending changes move', async () => {
    const { queryClient } = await openInstalled();
    expect(
      row('Example Library').getByRole('button', { name: 'Remover Example Library' }),
    ).toBeVisible();

    modsState.setInstalled({
      ...INSTALLED_MODS,
      items: INSTALLED_MODS.items.map((mod) =>
        mod.workshopId === '1000000001' ? { ...mod, pending: 'remove' as const } : mod,
      ),
    });
    act(() => {
      handleServerEvent({ type: 'changes', data: { pendingCount: 1 } }, queryClient);
    });

    const pending = await screen.findByText('Remoção pendente');
    expect(
      within(pending.closest('li')!).getByRole('link', { name: 'Mudanças pendentes' }),
    ).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await openInstalled();

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Mods screen, update notice', () => {
  const NOTICE = 'Atualização disponível, será baixada ao ligar';

  it('shows the notice on the card of the mod with a newer version, and on no other', async () => {
    await openInstalled();

    expect(row('Example Vehicles').getByText(NOTICE)).toBeInTheDocument();
    expect(screen.getAllByText(NOTICE)).toHaveLength(1);
  });

  it('shows nothing for a mod that is up to date or whose state is not known', async () => {
    modsState.setInstalled({
      ...INSTALLED_MODS,
      items: INSTALLED_MODS.items.map((mod, index) => ({
        ...mod,
        updateAvailable: index === 0 ? false : null,
      })),
    });
    await openInstalled();

    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('is text, with no button to update or to check for updates', async () => {
    await openInstalled();

    expect(screen.queryByRole('button', { name: /atualizar|verificar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /atualizar|verificar/i })).not.toBeInTheDocument();
  });

  it('shows it in the details of the mod too', async () => {
    const user = userEvent.setup();
    await openInstalled();

    await user.click(screen.getByRole('button', { name: 'Example Vehicles' }));

    const dialog = await screen.findByRole('dialog', { name: 'Example Vehicles' });
    expect(within(dialog).getByText(NOTICE)).toBeInTheDocument();
  });

  it('has no accessibility violations with the notice on screen', async () => {
    const { list } = await openInstalled();

    expect(await axe(list)).toHaveNoViolations();
  });
});

describe('removing a mod', () => {
  it('explains that a mod whose map is in use cannot be removed, with no password field', async () => {
    const user = userEvent.setup();
    free({ blocked: { reason: 'map_in_use', maps: ['example_town'] } });
    modsState.setInstalled({
      ...INSTALLED_MODS,
      items: INSTALLED_MODS.items.map((mod) => ({ ...mod, pending: null })),
    });
    await openInstalled();

    await user.click(
      screen.getByRole('button', { name: 'Mapa em uso: Example Town não pode ser removido' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Example Town não pode ser removido',
    });

    expect(within(dialog).getAllByText('example_town').length).toBeGreaterThan(0);
    expect(within(dialog).getByRole('button', { name: 'Entendi' })).toHaveFocus();
    expect(within(dialog).queryByLabelText('Sua senha')).not.toBeInTheDocument();
    expect(modsState.removeBodies()).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: 'Entendi' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says the same when the map could not be told, and when there is no recent backup', async () => {
    const user = userEvent.setup();
    free({ blocked: { reason: 'map_unknown' } });
    await openInstalled();

    let dialog = await openRemoval(user, 'Example Library');
    expect(within(dialog).getByText(/Não deu para saber se algum mapa/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Sua senha')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Entendi' }));

    free({ backup: { recent: false, lastSuccessAt: '2026-12-01T09:30:00.000Z' } });
    dialog = await openRemoval(user, 'Example Library');
    expect(within(dialog).getByText(/exige um backup recente/)).toBeInTheDocument();
    expect(within(dialog).getByText(/01\/12\/2026 06:30/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Sua senha')).not.toBeInTheDocument();
  });

  it('warns, lists the dependents and the backup, and only removes after "Li o aviso" and the password', async () => {
    const user = userEvent.setup();
    free({
      dependents: [{ workshopId: '1000000002', title: 'Example Vehicles' }],
      outcome: 'pending',
    });
    await openInstalled();

    const dialog = await openRemoval(user, 'Example Library');

    expect(
      within(dialog).getByText(
        /Itens, veículos e construções deste mod podem sumir do mundo salvo/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('1 mod depende dele')).toBeInTheDocument();
    expect(
      within(within(dialog).getByRole('list', { name: 'Mods que dependem dele' })).getByText(
        'Example Vehicles',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/08\/12\/2026 06:30/)).toBeInTheDocument();
    expect(within(dialog).getByText(/a remoção fica pendente/)).toBeInTheDocument();
    const remove = within(dialog).getByRole('button', { name: 'Remover mod' });
    expect(remove).toHaveAttribute('aria-disabled', 'true');

    await user.type(within(dialog).getByLabelText('Sua senha'), PASSWORD);
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Li o aviso' }));
    expect(remove).not.toHaveAttribute('aria-disabled');
  });

  it('sends the password and the acknowledgement in the body, says what happened and reads the list again', async () => {
    const user = userEvent.setup();
    await openInstalled();

    const dialog = await openRemoval(user, 'Example Library');
    expect(within(dialog).getByText(/o mod sai da lista agora/)).toBeInTheDocument();
    await confirmRemoval(user, dialog);

    expect(
      await screen.findByText('As mudanças valem na próxima vez que o servidor ligar.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Mod removido.')).toBeInTheDocument();
    expect(modsState.removeBodies()).toEqual([{ password: PASSWORD, acknowledgeDataLoss: true }]);
    await waitFor(() => {
      expect(screen.queryByText('Example Library')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says the removal is pending when the server is on', async () => {
    const user = userEvent.setup();
    modsState.setRemoval({ result: 'pending', changeId: 2, warnings: [], dependents: [] });
    await openInstalled();

    await confirmRemoval(user, await openRemoval(user, 'Example Library'));

    expect(
      await screen.findByText('será aplicada quando o servidor desligar ou reiniciar.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Remoção pendente:')).toBeInTheDocument();
  });

  it('keeps the dialog open with the error when the password is wrong, and clears the field', async () => {
    const user = userEvent.setup();
    await openInstalled();

    const dialog = await openRemoval(user, 'Example Library');
    await confirmRemoval(user, dialog, `${PASSWORD}${BAD_PASSWORD_SUFFIX}`);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Senha incorreta');
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Sua senha')).toHaveValue('');
    expect(screen.getByText('Example Library')).toBeInTheDocument();
  });

  it('closes the dialog and shows the block when too many wrong passwords locked the account', async () => {
    const user = userEvent.setup();
    const lockedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
    server.use(
      http.post('/api/mods/:workshopId/remove', () =>
        HttpResponse.json(makeErrorResponse({ code: 'ACCOUNT_LOCKED', details: { lockedUntil } }), {
          status: 423,
        }),
      ),
    );
    await openInstalled();

    await confirmRemoval(user, await openRemoval(user, 'Example Library'));

    expect(await screen.findByText('Conta bloqueada por enquanto')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('turns into the explanation when the removal finds the map in use after the check passed', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/mods/:workshopId/remove', () =>
        HttpResponse.json(
          makeErrorResponse({
            code: 'MOD_PROVIDES_MAP_IN_USE',
            details: { reason: 'map_in_use', maps: ['example_map'] },
          }),
          { status: 409 },
        ),
      ),
    );
    await openInstalled();

    await confirmRemoval(user, await openRemoval(user, 'Example Library'));

    const dialog = await screen.findByRole('dialog', {
      name: 'Example Library não pode ser removido',
    });
    expect(within(dialog).getAllByText('example_map').length).toBeGreaterThan(0);
    expect(within(dialog).queryByLabelText('Sua senha')).not.toBeInTheDocument();
  });

  it('turns into the backup explanation when the backup is gone by the time of the removal', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/mods/:workshopId/remove', () =>
        HttpResponse.json(
          makeErrorResponse({ code: 'NO_RECENT_BACKUP', details: { lastBackupAt: null } }),
          { status: 409 },
        ),
      ),
    );
    await openInstalled();

    await confirmRemoval(user, await openRemoval(user, 'Example Library'));

    const dialog = await screen.findByRole('dialog', {
      name: 'Example Library não pode ser removido',
    });
    expect(within(dialog).getByText(/nenhum até agora/)).toBeInTheDocument();
  });

  it('shows that the mod is no longer installed and reads the list again', async () => {
    const user = userEvent.setup();
    await openInstalled();
    const dialog = await openRemoval(user, 'Example Library');

    server.use(
      http.post('/api/mods/:workshopId/remove', () => {
        modsState.setInstalled({ ...INSTALLED_MODS, items: INSTALLED_MODS.items.slice(1) });
        return HttpResponse.json(makeErrorResponse({ code: 'MOD_NOT_INSTALLED' }), { status: 404 });
      }),
    );
    await confirmRemoval(user, dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Esse mod não está instalado no servidor.',
    );
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Remover Example Library' }),
      ).not.toBeInTheDocument();
    });
  });

  it('says so when the check fails, and tries again', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/mods/:workshopId/removal-check', () =>
        HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 503 }),
      ),
    );
    await openInstalled();

    const dialog = await openRemoval(user, 'Example Library');
    expect(await within(dialog).findByText(/Algo deu errado/)).toBeInTheDocument();

    server.resetHandlers();
    await user.click(within(dialog).getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('checkbox', { name: 'Li o aviso' })).toBeInTheDocument();
  });

  it('clears the password when the dialog closes', async () => {
    const user = userEvent.setup();
    await openInstalled();

    let dialog = await openRemoval(user, 'Example Library');
    await user.type(within(dialog).getByLabelText('Sua senha'), PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    dialog = await openRemoval(user, 'Example Library');
    expect(within(dialog).getByLabelText('Sua senha')).toHaveValue('');
    expect(within(dialog).getByRole('checkbox', { name: 'Li o aviso' })).not.toBeChecked();
  });
});
