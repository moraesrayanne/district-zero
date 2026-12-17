import type { ErrorCode } from '@dz/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { ERROR_MESSAGES } from '@/shared/api/errors';
import { axe } from '@/test/axe';
import { makeErrorResponse } from '@/test/msw/factories';
import { worldState } from '@/test/msw/handlers/world';
import { server } from '@/test/msw/server';
import { renderWithProviders } from '@/test/render';

import { WorldPage } from './WorldPage';

type User = ReturnType<typeof userEvent.setup>;

async function renderPage() {
  const view = await renderWithProviders(<WorldPage />);
  await screen.findByText('Tudo salvo.', { exact: false });
  return view;
}

async function chooseOption(user: User, field: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: new RegExp(option) }));
}

async function openReview(user: User) {
  await user.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
  return screen.findByRole('dialog');
}

function refuse(code: ErrorCode, status: number, details?: unknown) {
  server.use(
    http.post('/api/world/changes', () =>
      HttpResponse.json(makeErrorResponse({ code, ...(details ? { details } : {}) }), { status }),
    ),
  );
}

describe('WorldPage: review and save', () => {
  it.each([
    ['pending', /Ficam nas pendências do Painel até o servidor desligar ou reiniciar/],
    ['applied', /^As mudanças valem na próxima vez que o jogo ligar\.$/],
  ] as const)('says what happened when the result is %s', async (result, text) => {
    worldState.setResult(result);
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar 1 alteração' }));

    expect((await screen.findAllByText('1 opção salva')).length).toBeGreaterThan(0);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(worldState.saved()).toEqual([
      { changes: [{ key: 'AllowExteriorGenerator', value: false }] },
    ]);
  });

  it('shows the population and its multiplier, the second one "alterada junto"', async () => {
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'População de zumbis', 'Alta');
    const dialog = await openReview(user);

    expect(within(dialog).getByText('Revisar 2 alterações')).toBeInTheDocument();
    expect(within(dialog).getByText('Normal')).toBeInTheDocument();
    expect(within(dialog).getByText('Alta')).toBeInTheDocument();
    expect(within(dialog).getByText('1,00 ×')).toBeInTheDocument();
    expect(within(dialog).getByText('2,00 ×')).toBeInTheDocument();
    expect(within(dialog).getAllByText('alterada junto')).toHaveLength(1);

    await user.click(within(dialog).getByRole('button', { name: 'Salvar 2 alterações' }));
    await screen.findAllByText('2 opções salvas');
    expect(worldState.saved()[0]?.changes).toEqual([
      { key: 'Zombies', value: 3 },
      { key: 'ZombieConfig.PopulationMultiplier', value: 2 },
    ]);
  });

  it('puts the default back as an edit and writes nothing until the save', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    expect(screen.getByText('Alterado agora')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Restaurar padrão de Gerador do lado de fora' }),
    );
    expect(screen.queryByText('Alterado agora')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Restaurar padrão de Frequência do helicóptero' }),
    );
    expect(screen.getByText('1 alteração não salva')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Frequência do helicóptero' })).toHaveTextContent(
      'Rara (padrão)',
    );
    expect(worldState.saved()).toEqual([]);

    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar 1 alteração' }));
    await screen.findAllByText('1 opção salva');
    expect(worldState.saved()).toEqual([{ changes: [{ key: 'Helicopter', value: 2 }] }]);
  });

  it('has no restore for an option without a default or a read-only one', async () => {
    await renderPage();

    expect(screen.queryByRole('button', { name: /Restaurar padrão de Mapas/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Restaurar padrão de Versão/ })).toBeNull();
  });

  it('marks each option the server refused, focuses the first and keeps the edits', async () => {
    refuse('SETTING_VALUE_INVALID', 400, {
      problems: [
        { key: 'Helicopter', reason: 'choice' },
        { key: 'ZombieConfig.ZombiesCountBeforeDelete', reason: 'max' },
      ],
    });
    const user = userEvent.setup();
    await renderPage();

    const limit = screen.getByRole('textbox', { name: 'Limite de zumbis antes de apagar' });
    await user.clear(limit);
    await user.type(limit, '4000');
    await chooseOption(user, 'Frequência do helicóptero', 'Frequente');
    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar 2 alterações' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(limit).toHaveAttribute('aria-invalid', 'true');
    const helicopter = screen.getByRole('combobox', { name: 'Frequência do helicóptero' });
    expect(helicopter).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => {
      expect(limit).toHaveFocus();
    });
    expect(limit).toHaveValue('4000');
    expect(screen.getByText('Use um valor entre 0 e 5.000.')).toBeInTheDocument();
    expect(screen.getByText('Escolha um dos valores da lista.')).toBeInTheDocument();
    const message = document.getElementById(helicopter.getAttribute('aria-describedby') ?? '');
    expect(message).toHaveTextContent('Escolha um dos valores da lista.');
    expect(screen.getByText('2 alterações não salvas')).toBeInTheDocument();
    expect(screen.getByText('Corrija os campos com erro para salvar.')).toBeInTheDocument();

    await chooseOption(user, 'Frequência do helicóptero', 'Rara');
    expect(helicopter).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText('Escolha um dos valores da lista.')).not.toBeInTheDocument();
  });

  it.each([
    ['BACKUP_RUNNING', 409],
    ['SERVER_BUSY', 409],
    ['WRITES_BLOCKED', 409],
    ['FILE_WRITE_FAILED', 500],
    ['SETTING_READ_ONLY', 400],
    ['SETTING_UNKNOWN', 400],
    ['SANDBOX_VARS_INVALID', 409],
  ] as const)('says %s in its own words and keeps the edits', async (code, status) => {
    refuse(code, status);
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar 1 alteração' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(ERROR_MESSAGES[code]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(screen.getByText('1 alteração não salva')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Gerador do lado de fora' })).not.toBeChecked();
  });

  it('shows "Salvando" and sends only once while the server answers', async () => {
    server.use(
      http.post('/api/world/changes', async ({ request }) => {
        worldState.saved().push((await request.json()) as never);
        await delay(150);
        return HttpResponse.json({ result: 'applied', changeIds: [1], derived: [], warnings: [] });
      }),
    );
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    const dialog = await openReview(user);
    const save = within(dialog).getByRole('button', { name: 'Salvar 1 alteração' });
    await user.click(save);
    await user.click(save);

    await waitFor(() => {
      expect(save).toHaveAttribute('aria-busy', 'true');
    });
    await screen.findAllByText('1 opção salva');
    expect(worldState.saved()).toHaveLength(1);
  });

  it('has no accessibility violations in the review or with an error under a field', async () => {
    const user = userEvent.setup();
    const { container } = await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    const review = await openReview(user);
    expect(await axe(review)).toHaveNoViolations();

    refuse('FILE_WRITE_FAILED', 500);
    await user.click(screen.getByRole('button', { name: 'Salvar 1 alteração' }));
    await within(review).findByRole('alert');
    expect(await axe(review)).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: 'Voltar' }));

    server.resetHandlers();
    refuse('SETTING_VALUE_INVALID', 400, {
      problems: [{ key: 'AllowExteriorGenerator', reason: 'type' }],
    });
    await openReview(user);
    await user.click(screen.getByRole('button', { name: 'Salvar 1 alteração' }));
    await screen.findByText('O jogo não aceita esse valor para esta opção.');
    expect(await axe(container)).toHaveNoViolations();
  });
});
