import type { ErrorCode } from '@dz/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { handleServerEvent } from '@/app/server-events';
import { axe } from '@/test/axe';
import { worldState } from '@/test/msw/handlers/world';
import { makeErrorResponse } from '@/test/msw/factories';
import { server } from '@/test/msw/server';
import { createTestQueryClient, renderWithProviders } from '@/test/render';

import { MAPS, worldFixture } from '../test/fixture';

import { WorldPage } from './WorldPage';

async function renderPage(queryClient = createTestQueryClient()) {
  const view = await renderWithProviders(<WorldPage />, { queryClient });
  await screen.findByText('Tudo salvo.', { exact: false });
  return { ...view, queryClient };
}

async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  field: string,
  option: string,
) {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: new RegExp(option) }));
}

function failWorld(code: string, status = 409) {
  server.use(
    http.get('/api/world', () =>
      HttpResponse.json(makeErrorResponse({ code: code as ErrorCode }), { status }),
    ),
  );
}

describe('WorldPage', () => {
  it('shows the 15 categories and the number of options the API counted', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Mundo' })).toBeInTheDocument();
    expect(screen.getByText(/330 opções em 15 categorias/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Categorias' })).getAllByRole('button'),
    ).toHaveLength(15);
    expect(
      screen.getByRole('heading', { level: 2, name: 'População de zumbis' }),
    ).toBeInTheDocument();
  });

  it('writes the values as the person reads them, with unit, limits and list labels', async () => {
    await renderPage();

    expect(screen.getByRole('textbox', { name: 'Multiplicador de população' })).toHaveValue('1,00');
    expect(screen.getByRole('textbox', { name: 'Limite de zumbis antes de apagar' })).toHaveValue(
      '300',
    );
    expect(screen.getByText('Entre 0 e 5.000')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'População de zumbis' })).toHaveTextContent(
      'Normal (padrão)',
    );
    expect(screen.getByRole('combobox', { name: 'Frequência do helicóptero' })).toHaveTextContent(
      'Às vezes',
    );
  });

  it('shows the menu of categories while the options load, with no invented data', async () => {
    server.use(
      http.get('/api/world', async () => {
        await delay('infinite');
        return HttpResponse.json(worldFixture());
      }),
    );
    await renderWithProviders(<WorldPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Carregando as opções do mundo');
    expect(
      within(screen.getByRole('navigation', { name: 'Categorias' })).getAllByRole('button'),
    ).toHaveLength(15);
    expect(screen.queryByText(/opções em/)).not.toBeInTheDocument();
  });

  it('has no accessibility violations in the list, the menu, the loading and the error', async () => {
    const loading = await (async () => {
      server.use(
        http.get('/api/world', async () => {
          await delay('infinite');
          return HttpResponse.json(worldFixture());
        }),
      );
      return renderWithProviders(<WorldPage />);
    })();
    expect(await axe(loading.container)).toHaveNoViolations();
    loading.unmount();

    server.resetHandlers();
    failWorld('SANDBOX_VARS_INVALID');
    const failed = await renderWithProviders(<WorldPage />);
    await screen.findByText('Não foi possível ler as configurações do servidor');
    expect(await axe(failed.container)).toHaveNoViolations();
    failed.unmount();

    server.resetHandlers();
    const { container } = await renderPage();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('marks an option that waits for another person and the one they changed last', async () => {
    await renderPage();

    expect(screen.getByText('pendente · Jack')).toBeInTheDocument();
    expect(screen.getByText(/Ray alterou/)).toBeInTheDocument();
  });

  it('shows a read-only option with the lock, the reason and no way to change it', async () => {
    await renderPage();

    const field = screen.getByRole('textbox', { name: 'Versão do arquivo' });
    expect(field).toHaveAttribute('readonly');
    expect(field).toHaveValue('6');
    expect(screen.getByText(/Somente leitura · Escrita pelo jogo/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Restaurar padrão de Versão do arquivo' }),
    ).not.toBeInTheDocument();
  });

  it('shows the key and the discreet help of an option the catalog does not describe', async () => {
    await renderPage();

    expect(screen.getByText('Sem descrição em português ainda.')).toBeInTheDocument();
    expect(screen.getAllByText('SomeMod.HiddenSwitch').length).toBeGreaterThan(0);
  });

  it('never calls an option without a default "alterado"', async () => {
    const user = userEvent.setup();
    await renderPage();

    const field = screen.getByRole('textbox', { name: MAPS.name });
    await user.type(field, ';Riverside, KY');

    expect(screen.getByText('1 alteração não salva')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `Restaurar padrão de ${MAPS.name}` }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Alterado agora')).not.toBeInTheDocument();
  });

  it('counts the unsaved changes and discards them', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));

    expect(screen.getByText('1 alteração não salva')).toBeInTheDocument();
    expect(screen.getByText('Alterado agora')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(screen.queryByText('1 alteração não salva')).not.toBeInTheDocument();
  });

  it('moves the multiplier along with the population and restores the default', async () => {
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'População de zumbis', 'Alta');

    expect(screen.getByRole('textbox', { name: 'Multiplicador de população' })).toHaveValue('2,00');
    expect(screen.getByText('2 alterações não salvas')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Restaurar padrão de População de zumbis' }),
    );

    expect(screen.queryByText(/^\d+ alterações? não salvas?$/)).not.toBeInTheDocument();
  });

  it('blocks the review while a number has an error', async () => {
    const user = userEvent.setup();
    await renderPage();

    const field = screen.getByRole('textbox', { name: 'Limite de zumbis antes de apagar' });
    await user.clear(field);
    await user.type(field, '6000');

    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Use um valor entre 0 e 5.000.').length).toBeGreaterThan(0);
    expect(screen.getByText('Corrija os campos com erro para salvar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('reviews and saves the edits as the raw values of the file', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    await chooseOption(user, 'Duração da noite', 'Longa');
    await user.click(screen.getByRole('button', { name: 'Revisar e salvar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Revisar 2 alterações' });
    expect(within(dialog).getByText('Não')).toBeInTheDocument();
    expect(within(dialog).getByText('Longa')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Salvar 2 alterações' }));

    expect(await screen.findByText('2 opções salvas')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(worldState.saved()).toEqual([
      {
        changes: [
          { key: 'AllowExteriorGenerator', value: false },
          { key: 'NightLength', value: 3 },
        ],
      },
    ]);
  });

  it('filters by text, by "só alteradas" and says when nothing is left', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.type(screen.getByRole('searchbox', { name: 'Buscar opções' }), 'helicóptero');
    expect(screen.getByText('Frequência do helicóptero')).toBeInTheDocument();
    expect(screen.queryByText('Duração da noite')).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Buscar opções' }));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar opções' }), 'radiação nuclear');
    expect(
      await screen.findByText('Nenhuma opção encontrada para "radiação nuclear"'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await user.click(screen.getByRole('button', { name: /Só alteradas do padrão/ }));

    expect(screen.getByText('Frequência do helicóptero')).toBeInTheDocument();
    expect(screen.queryByText('Multiplicador de população')).not.toBeInTheDocument();
  });

  it('explains when the settings cannot be read and tries again', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/world', () => HttpResponse.error()));
    await renderWithProviders(<WorldPage />);

    expect(
      await screen.findByText('Não foi possível ler as configurações do servidor'),
    ).toBeInTheDocument();
    expect(screen.getByText(/sem comunicação com o servidor/)).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Tudo salvo.', { exact: false })).toBeInTheDocument();
  });

  it.each([
    ['SANDBOX_VARS_INVALID', /formato que impede a troca segura/],
    ['INI_UNREADABLE', /Não foi possível ler o arquivo de configuração do jogo/],
  ])('names the cause in plain words when the API says %s', async (code, text) => {
    failWorld(code, code === 'INI_UNREADABLE' ? 500 : 409);
    await renderWithProviders(<WorldPage />);

    expect(
      await screen.findByText('Não foi possível ler as configurações do servidor'),
    ).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('reads the options again on the changes event and keeps what was being edited', async () => {
    const user = userEvent.setup();
    const { queryClient } = await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    expect(screen.queryByText('pendente · Jack')).toBeInTheDocument();

    const next = worldFixture();
    const night = next.categories
      .flatMap(({ groups }) => groups.flatMap(({ settings }) => settings))
      .find(({ key }) => key === 'NightLength');
    if (!night) throw new Error('Missing NightLength');
    night.pending = {
      changeId: 9,
      value: 3,
      author: { kind: 'user', id: 2, name: 'Jack' },
      createdAt: '2026-12-02T12:00:00.000Z',
    };
    worldState.set(next);

    act(() => {
      handleServerEvent({ type: 'changes', data: { pendingCount: 1 } }, queryClient);
    });

    await waitFor(() => {
      expect(screen.getAllByText('pendente · Jack')).toHaveLength(2);
    });
    expect(screen.getByRole('switch', { name: 'Gerador do lado de fora' })).not.toBeChecked();
    expect(screen.getByText('1 alteração não salva')).toBeInTheDocument();
  });
});
