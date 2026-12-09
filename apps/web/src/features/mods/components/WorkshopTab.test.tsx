import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { http, HttpResponse, makeErrorResponse, modsState, server } from '@/test/msw';
import { renderApp } from '@/test/render-app';

type User = ReturnType<typeof userEvent.setup>;

async function openWorkshop(path = '/mods') {
  const view = await renderApp(path);
  const list = await screen.findByRole('list', { name: 'Mods da Workshop' });
  return { ...view, list };
}

function card(name: string) {
  const item = screen.getByRole('heading', { name }).closest('article');
  if (!item) throw new Error(`No card for ${name}`);
  return within(item);
}

async function openInstall(user: User, name: string) {
  await user.click(screen.getByRole('button', { name: `Instalar ${name}` }));
  return screen.findByRole('dialog', { name: `Instalar ${name}` });
}

beforeEach(() => {
  modsState.reset();
});

describe('Workshop tab, the list', () => {
  it('shows the mods with the numbers in pt-BR, the update date and the first page of the total', async () => {
    await openWorkshop();

    const library = card('Example Library');
    expect(library.getByText(/1\.001 inscritos · atualizado/)).toBeInTheDocument();
    expect(library.getByText('Build 42')).toBeInTheDocument();
    expect(screen.getByText('Mostrando 1–12 de 37')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Mods da Workshop' })).getAllByRole('article'),
    ).toHaveLength(12);
  });

  it('marks the installed ones with icon and text, and the button does not install again', async () => {
    const user = userEvent.setup();
    await openWorkshop();

    const installed = card('Example Library').getByRole('button', {
      name: 'Example Library: já instalado',
    });
    expect(installed).toHaveTextContent('Instalado');
    expect(installed).toHaveAttribute('aria-disabled', 'true');
    expect(installed.querySelector('svg')).not.toBeNull();
    await user.click(installed);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    expect(
      card('Example Town').getByRole('button', { name: 'Example Town: instalação pendente' }),
    ).toHaveTextContent('Instalação pendente');
    expect(screen.getByRole('button', { name: 'Instalar Example Boat' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('links each card to the Steam page, in a new tab', async () => {
    await openWorkshop();

    const link = card('Example Boat').getByRole('link', { name: /Abrir Example Boat na Steam/ });
    expect(link).toHaveAttribute(
      'href',
      'https://steamcommunity.com/sharedfiles/filedetails/?id=1000000013',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('searches with Enter, writes the text in the address and keeps the Back button', async () => {
    const user = userEvent.setup();
    const { router } = await openWorkshop();

    await user.type(
      screen.getByRole('searchbox', { name: 'Buscar mods por nome' }),
      'filler 0{Enter}',
    );

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'filler 0' });
    });
    const list = await screen.findByRole('list', { name: 'Mods da Workshop' });
    await waitFor(() => {
      expect(within(list).getAllByRole('article')).toHaveLength(9);
    });
    expect(modsState.searches().at(-1)).toMatchObject({ q: 'filler 0', page: '1' });

    router.history.back();

    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: 'Buscar mods por nome' })).toHaveValue('');
    });
    expect(router.state.location.search).toEqual({});
    expect(await screen.findByText('Mostrando 1–12 de 37')).toBeInTheDocument();
  });

  it('waits 400 ms after the last key before searching', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const calls = modsState.searches().length;

    await user.type(screen.getByRole('searchbox', { name: 'Buscar mods por nome' }), 'boat');
    expect(modsState.searches().at(-1)).not.toHaveProperty('q');
    expect(modsState.searches()).toHaveLength(calls);

    await waitFor(() => {
      expect(modsState.searches().at(-1)).toMatchObject({ q: 'boat' });
    });
    expect(modsState.searches()).toHaveLength(calls + 1);
    expect(await screen.findByText('Mostrando 1–1 de 1')).toBeInTheDocument();
  });

  it('changes the order and the page in the address and reads the list again; a new order goes back to page 1', async () => {
    const user = userEvent.setup();
    const { router } = await openWorkshop();

    await user.click(screen.getByRole('button', { name: 'Página 2' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ page: 2 });
    });
    expect(await screen.findByText('Mostrando 13–24 de 37')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mais inscritos' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ sort: 'subscriptions' });
    });
    expect(await screen.findByText('Mostrando 1–12 de 37')).toBeInTheDocument();
    expect(modsState.searches().at(-1)).toMatchObject({ sort: 'subscriptions', page: '1' });
  });

  it('changes how many mods go on a page', async () => {
    const user = userEvent.setup();
    const { router } = await openWorkshop();

    await user.click(screen.getByRole('combobox', { name: 'Por página' }));
    await user.click(await screen.findByRole('option', { name: '24' }));

    await waitFor(() => {
      expect(router.state.location.search).toEqual({ perPage: 24 });
    });
    expect(await screen.findByText('Mostrando 1–24 de 37')).toBeInTheDocument();
  });

  it('shows the same list when the address is opened again', async () => {
    await renderApp('/mods?tab=workshop&q=filler&sort=recent&page=2&perPage=12');

    expect(await screen.findByText('Mostrando 13–24 de 30')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Buscar mods por nome' })).toHaveValue('filler');
    expect(screen.getByRole('button', { name: 'Mais recentes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(modsState.searches().at(-1)).toEqual({
      q: 'filler',
      sort: 'recent',
      page: '2',
      perPage: '12',
    });
  });

  it('falls to the defaults when the address has values that do not fit', async () => {
    await renderApp('/mods?sort=best&page=-3&perPage=13&q=');

    expect(await screen.findByText('Mostrando 1–12 de 37')).toBeInTheDocument();
    expect(modsState.searches().at(-1)).toEqual({
      sort: 'relevance',
      page: '1',
      perPage: '12',
    });
  });

  it('shows the last page that exists when the address asks for one past the end', async () => {
    const { router } = await renderApp('/mods?page=99');

    expect(await screen.findByText('Mostrando 37–37 de 37')).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ page: 4 });
    });
  });

  it('says so when nothing was found, and suggests the Workshop ID', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/mods?q=zzzz');

    expect(await screen.findByText('Nenhum mod encontrado para "zzzz"')).toBeInTheDocument();
    expect(screen.getByText(/Instalar pelo Workshop ID/, { selector: 'p' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Instalar pelo Workshop ID' }));
    expect(screen.getByRole('textbox', { name: 'Instalar pelo Workshop ID' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Limpar busca' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
    expect(await screen.findByText('Mostrando 1–12 de 37')).toBeInTheDocument();
  });

  it('says the Steam did not answer, keeps the other tab, and tries again', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/mods/workshop', () =>
        HttpResponse.json(makeErrorResponse({ code: 'STEAM_UNAVAILABLE' }), { status: 502 }),
      ),
    );
    await renderApp('/mods');

    expect(
      await screen.findByText('A Steam não respondeu. Tente de novo em instantes.'),
    ).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('list', { name: 'Mods da Workshop' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Instalados/ }));
    expect(await screen.findByRole('list', { name: 'Mods instalados' })).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await openWorkshop();

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Workshop tab, installing by ID', () => {
  async function typeId(user: User, text: string) {
    await user.type(
      screen.getByRole('textbox', { name: 'Instalar pelo Workshop ID' }),
      `${text}{Enter}`,
    );
  }

  it.each([
    ['the number', '1000000013'],
    [
      'the address of the page',
      'https://steamcommunity.com/sharedfiles/filedetails/?id=1000000013',
    ],
  ])('opens the window of installation with %s', async (_name, text) => {
    const user = userEvent.setup();
    await openWorkshop();

    await typeId(user, text);

    expect(
      await screen.findByRole('dialog', { name: 'Instalar Example Boat' }),
    ).toBeInTheDocument();
  });

  it.each([
    'abc',
    'https://steamcommunity.com/sharedfiles/filedetails/',
    'https://example.com/?id=1',
  ])('refuses %s in the field, without asking the API', async (text) => {
    const user = userEvent.setup();
    const asked = vi.fn();
    server.use(
      http.get('/api/mods/workshop/:workshopId', () => {
        asked();
        return HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 });
      }),
    );
    await openWorkshop();

    await typeId(user, text);

    expect(
      screen.getByText('Digite só o número do item ou cole o endereço da página dele na Workshop.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(asked).not.toHaveBeenCalled();
  });

  it.each([
    ['1000000020', /coleção/],
    ['1000000021', /outro jogo/],
    ['1999999999', /não está disponível/],
  ])('says why the item %s cannot be installed', async (id, text) => {
    const user = userEvent.setup();
    await openWorkshop();

    await typeId(user, id);

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

describe('the window of installation', () => {
  it('shows the Mod IDs found on the page, and the way to the item', async () => {
    const user = userEvent.setup();
    await openWorkshop();

    const dialog = await openInstall(user, 'Example Vehicle Pack');

    expect(await within(dialog).findByText('ExampleVehiclePack')).toBeInTheDocument();
    expect(within(dialog).getByText('ExampleVehiclePackTrailers')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/2 Mod IDs detectados na página da Workshop/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('link', { name: /Workshop ID 1000000011|1000000011/ }),
    ).toHaveAttribute('href', 'https://steamcommunity.com/sharedfiles/filedetails/?id=1000000011');
  });

  it('starts empty, with the note, when the page had no Mod ID', async () => {
    const user = userEvent.setup();
    await openWorkshop();

    const dialog = await openInstall(user, 'Example Boat');

    expect(
      await within(dialog).findByText(
        'Não encontramos o Mod ID na página do mod. Confira na página e digite.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Instalar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('refuses a Mod ID that breaks the file, in the field and without calling the API', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Boat');

    await user.type(await within(dialog).findByLabelText('Mod IDs'), 'a;b{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'O Mod ID "a;b" não pode ter ; nem =',
    );
    const install = within(dialog).getByRole('button', { name: 'Instalar' });
    expect(install).toHaveAttribute('aria-disabled', 'true');
    await user.click(install);
    expect(modsState.installBodies()).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: 'Remover a;b' }));
    await user.type(within(dialog).getByLabelText('Mod IDs'), 'ExampleBoat{Enter}');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Instalar' })).not.toHaveAttribute(
        'aria-disabled',
      );
    });
  });

  it('installs with the Mod IDs the person edited and says the change goes in when the server is off', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Boat');
    expect(await within(dialog).findByText(/Grava agora/)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Mod IDs'), 'ExampleBoat{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    expect(
      await screen.findByText(
        'Example Boat instalado. As mudanças valem na próxima vez que o servidor ligar.',
      ),
    ).toBeInTheDocument();
    expect(modsState.installBodies()).toEqual([
      {
        workshopId: '1000000013',
        modIds: ['ExampleBoat'],
        mapFolders: [],
        acknowledgeMissingDependencies: false,
      },
    ]);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      await screen.findByRole('button', { name: 'Example Boat: já instalado' }),
    ).toBeInTheDocument();
  });

  it('says the installation is pending when the server is on, and the message after installing says so', async () => {
    const user = userEvent.setup();
    modsState.setCheck({
      outcome: 'pending',
      otherUsersPending: [{ kind: 'user', id: 2, name: 'Bia' }],
    });
    modsState.setInstall({ result: 'pending', changeId: 3, warnings: [], missingDependencies: [] });
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Base');

    expect(
      await within(dialog).findByText(
        'O servidor está ligado: a instalação fica pendente até ele desligar ou reiniciar.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Bia já tem mudanças pendentes/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    expect(
      await screen.findByText(
        'Instalação pendente: Example Base será aplicado quando o servidor desligar ou reiniciar.',
      ),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Example Base: instalação pendente' }),
    ).toBeInTheDocument();
  });

  it('warns about what is missing and only installs with "Instalar mesmo assim"', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Vehicle Pack');

    const required = await within(dialog).findByRole('list');
    expect(within(required).getByText('Example Base')).toBeInTheDocument();
    expect(within(required).getByText('Falta')).toBeInTheDocument();
    const install = within(dialog).getByRole('button', { name: 'Instalar' });
    expect(install).toHaveAttribute('aria-disabled', 'true');

    await user.click(within(dialog).getByRole('checkbox', { name: 'Instalar mesmo assim' }));
    // The button is another element once there is no reason to wait.
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Instalar' })).not.toHaveAttribute(
        'aria-disabled',
      );
    });
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    await waitFor(() => {
      expect(modsState.installBodies()).toEqual([
        expect.objectContaining({ workshopId: '1000000011', acknowledgeMissingDependencies: true }),
      ]);
    });
  });

  it('installs the missing item first and comes back to the first one with nothing missing', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Vehicle Pack');

    await user.click(
      await within(dialog).findByRole('button', { name: 'Instalar Example Base primeiro' }),
    );
    const base = await screen.findByRole('dialog', { name: 'Instalar Example Base' });
    await user.click(await within(base).findByRole('button', { name: 'Instalar' }));

    const back = await screen.findByRole('dialog', { name: 'Instalar Example Vehicle Pack' });
    expect(await within(back).findAllByText('Instalado')).not.toHaveLength(0);
    expect(
      within(back).queryByRole('checkbox', { name: 'Instalar mesmo assim' }),
    ).not.toBeInTheDocument();
    expect(within(back).getByRole('button', { name: 'Instalar' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('asks again when the list of what is missing changed under the window', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/mods', () =>
        HttpResponse.json(
          makeErrorResponse({
            code: 'MISSING_DEPENDENCIES',
            details: { items: [{ workshopId: '1000000012', title: 'Example Base' }] },
          }),
          { status: 409 },
        ),
      ),
    );
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Boat');

    await user.type(await within(dialog).findByLabelText('Mod IDs'), 'ExampleBoat{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    expect(
      await within(dialog).findByText('A lista do que falta mudou. Confira e confirme de novo.'),
    ).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it('says another person installed it in the meantime, and reads the list again', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/mods', () => {
        modsState.setCheck({ alreadyInstalled: true });
        return HttpResponse.json(
          makeErrorResponse({
            code: 'MOD_ALREADY_INSTALLED',
            details: { pendingRemoval: false, pendingInstall: false },
          }),
          { status: 409 },
        );
      }),
    );
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Boat');

    await user.type(await within(dialog).findByLabelText('Mod IDs'), 'ExampleBoat{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    const alerts = await within(dialog).findAllByRole('alert');
    expect(
      alerts.some((alert) =>
        /já está instalado ou tem uma instalação esperando/.test(alert.textContent),
      ),
    ).toBe(true);
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Instalar' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });
  });

  it('lets the person keep or take out each map, and says where it goes in the list', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Map Pack');

    const map = await within(dialog).findByRole('checkbox', { name: 'example_map_pack' });
    expect(map).toBeChecked();
    expect(within(dialog).getByText(/antes de/)).toHaveTextContent('Muldraugh, KY');
    await user.click(map);
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    await waitFor(() => {
      expect(modsState.installBodies()).toEqual([expect.objectContaining({ mapFolders: [] })]);
    });
  });

  it('keeps the window open with the message when the operation cannot go on', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/mods', () =>
        HttpResponse.json(
          makeErrorResponse({
            code: 'BACKUP_RUNNING',
            details: { since: '2026-12-08T10:00:00.000Z' },
          }),
          {
            status: 409,
          },
        ),
      ),
    );
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Boat');

    await user.type(await within(dialog).findByLabelText('Mod IDs'), 'ExampleBoat{Enter}');
    await user.click(within(dialog).getByRole('button', { name: 'Instalar' }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const user = userEvent.setup();
    await openWorkshop();
    const dialog = await openInstall(user, 'Example Vehicle Pack');
    await within(dialog).findByText('ExampleVehiclePack');

    expect(await axe(dialog)).toHaveNoViolations();
  });
});
