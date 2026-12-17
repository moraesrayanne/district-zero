import type { WorldResponse } from '@dz/shared';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { handleServerEvent } from '@/app/server-events';
import { axe } from '@/test/axe';
import { makeErrorResponse } from '@/test/msw/factories';
import { worldState } from '@/test/msw/handlers/world';
import { server } from '@/test/msw/server';
import { createTestQueryClient, renderWithProviders } from '@/test/render';

import { worldFixture } from '../test/fixture';

import { WorldPage } from './WorldPage';

type User = ReturnType<typeof userEvent.setup>;

const JACK = { kind: 'user', id: 2, name: 'Jack' } as const;
// The signed-in user of the tests has id 1 (the default session).
const ME = { kind: 'user', id: 1, name: 'Ray' } as const;
const AT = new Date(Date.now() - 2 * 60_000).toISOString();

// The world as the server has it, with a change waiting from `author` on each key given.
function worldWith(pending: Record<string, { author: typeof JACK | typeof ME; value: number }>) {
  const world: WorldResponse = worldFixture();
  for (const category of world.categories) {
    for (const group of category.groups) {
      for (const setting of group.settings) {
        const wait = pending[setting.key];
        if (wait) {
          setting.pending = { changeId: 5, createdAt: AT, ...wait };
        } else {
          delete setting.pending;
        }
      }
    }
  }
  return world;
}

async function renderPage() {
  const queryClient = createTestQueryClient();
  await renderWithProviders(<WorldPage />, { queryClient });
  await screen.findByText('Tudo salvo.', { exact: false });
  return queryClient;
}

async function chooseOption(user: User, field: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: new RegExp(option) }));
}

async function openReview(user: User) {
  await user.click(screen.getByRole('button', { name: 'Revisar e salvar' }));
  return screen.findByRole('dialog');
}

const saveButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: /^Salvar/ });

describe('WorldPage: conflict between two people', () => {
  it('shows who has a change waiting and holds the save until it is decided', async () => {
    worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    expect(screen.getByText(/Jack já alterou esta opção para "Longa"/)).toBeInTheDocument();

    const dialog = await openReview(user);
    const group = within(dialog).getByRole('group', { name: 'Conflito em Duração da noite' });
    expect(within(group).getByText(/Jack já alterou esta opção para "Longa"/)).toBeInTheDocument();
    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getByText('Resolva o conflito para salvar.')).toBeInTheDocument();

    await user.click(saveButton(dialog));
    expect(worldState.saved()).toEqual([]);
  });

  it("is no conflict when the pending change is the person's own", async () => {
    worldState.set(worldWith({ NightLength: { author: ME, value: 3 } }));
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);

    expect(within(dialog).queryByRole('group', { name: /Conflito em/ })).not.toBeInTheDocument();
    expect(saveButton(dialog)).not.toHaveAttribute('aria-disabled');
  });

  it('"Manter a de Jack" drops the edit and shows the value that waits', async () => {
    worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole('button', { name: 'Manter a de Jack' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('combobox', { name: 'Duração da noite' })).toHaveTextContent('Longa');
    expect(screen.queryByText(/alteração não salva|alterações não salvas/)).not.toBeInTheDocument();
    expect(worldState.saved()).toEqual([]);
  });

  it('"Usar a minha" puts the key in replace and the request leaves with it', async () => {
    worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);
    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');

    await user.click(within(dialog).getByRole('button', { name: 'Usar a minha' }));
    expect(within(dialog).getByText(/Vai substituir a mudança de Jack/)).toBeInTheDocument();
    expect(saveButton(dialog)).not.toHaveAttribute('aria-disabled');

    await user.click(saveButton(dialog));
    await screen.findAllByText('2 opções salvas');
    expect(worldState.saved()).toEqual([
      {
        changes: [
          { key: 'AllowExteriorGenerator', value: false },
          { key: 'NightLength', value: 1 },
        ],
        replace: ['NightLength'],
      },
    ]);
  });

  it('lets the person decide again after "Usar a minha"', async () => {
    worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);
    await user.click(within(dialog).getByRole('button', { name: 'Usar a minha' }));
    await user.click(within(dialog).getByRole('button', { name: /Decidir de novo/ }));

    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).getByRole('group', { name: /Conflito em/ })).toBeInTheDocument();
  });

  it('asks only about the option in conflict, and counts from three on', async () => {
    worldState.set(
      worldWith({
        NightLength: { author: JACK, value: 3 },
        DayLength: { author: JACK, value: 3 },
        Helicopter: { author: JACK, value: 4 },
      }),
    );
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    await chooseOption(user, 'Duração do dia', 'Curta');
    await chooseOption(user, 'Frequência do helicóptero', 'Rara');
    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    const dialog = await openReview(user);

    expect(within(dialog).getAllByRole('group', { name: /Conflito em/ })).toHaveLength(3);
    expect(within(dialog).getByText(/0 de 3 resolvidos/)).toBeInTheDocument();
    await user.click(within(dialog).getAllByRole('button', { name: 'Usar a minha' })[0] as never);
    expect(within(dialog).getByText(/1 de 3 resolvidos/)).toBeInTheDocument();
  });

  it('reopens the review with the conflicts when the server answers CHANGE_CONFLICT', async () => {
    server.use(
      http.post('/api/world/changes', () => {
        worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
        return HttpResponse.json(
          makeErrorResponse({
            code: 'CHANGE_CONFLICT',
            details: {
              conflicts: [{ key: 'NightLength', author: JACK, changeId: 5, value: 3 }],
            },
          }),
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);
    expect(within(dialog).queryByRole('group', { name: /Conflito em/ })).not.toBeInTheDocument();
    await user.click(saveButton(dialog));

    expect(
      await within(dialog).findByRole('group', { name: 'Conflito em Duração da noite' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Decida cada conflito/);
    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows a conflict that appears with the dialog open, announces it and keeps the edits', async () => {
    const user = userEvent.setup();
    const queryClient = await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);
    expect(within(dialog).queryByRole('group', { name: /Conflito em/ })).not.toBeInTheDocument();

    worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
    act(() => {
      handleServerEvent({ type: 'changes', data: { pendingCount: 1 } }, queryClient);
    });

    expect(
      await within(dialog).findByRole('group', { name: 'Conflito em Duração da noite' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Jack alterou Duração da noite enquanto você revisava.', {
        selector: '[aria-live="polite"]',
      }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('table', { name: 'Alterações' })).toHaveTextContent(
      'Gerador do lado de fora',
    );

    worldState.set(worldWith({}));
    act(() => {
      handleServerEvent({ type: 'changes', data: { pendingCount: 0 } }, queryClient);
    });

    await waitFor(() => {
      expect(within(dialog).queryByRole('group', { name: /Conflito em/ })).not.toBeInTheDocument();
    });
    expect(
      within(dialog).getByText(/Um conflito deixou de existir/, {
        selector: '[aria-live="polite"]',
      }),
    ).toBeInTheDocument();
    expect(saveButton(dialog)).not.toHaveAttribute('aria-disabled');
  });

  it('has no accessibility violations in the dialog with conflicts', async () => {
    worldState.set(worldWith({ NightLength: { author: JACK, value: 3 } }));
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    const dialog = await openReview(user);
    expect(await axe(dialog)).toHaveNoViolations();

    await user.click(within(dialog).getByRole('button', { name: 'Usar a minha' }));
    expect(await axe(dialog)).toHaveNoViolations();
  });
});
