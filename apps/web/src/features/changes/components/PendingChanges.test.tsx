import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { handleServerEvent } from '@/app/server-events';
import { axe } from '@/test/axe';
import { setViewportWidth } from '@/test/match-media';
import { authState, changesState, makePendingChange, server, http, HttpResponse } from '@/test/msw';
import { createTestQueryClient, renderWithProviders } from '@/test/render';

import { PendingChanges } from './PendingChanges';
import { PendingChangesAlert } from './PendingChangesAlert';
import { UnappliedChangesAlert } from './UnappliedChangesAlert';

function makeChange(id: number, name: string, title: string, createdAt: string) {
  return makePendingChange({
    id,
    createdAt,
    author: { kind: 'user', id, name },
    intent: {
      type: 'mod.install',
      workshopId: `10000000${id}`,
      title,
      modIds: [`Sample${id}`],
      maps: [],
      requires: [],
    },
  });
}

// The notices of the toasts are list items too: only the rows of the list count.
const list = () => screen.queryByRole('list', { name: 'Mudanças pendentes' });
const rows = () => (list() ? within(list() as HTMLElement).queryAllByRole('listitem') : []);
const findRows = async () => {
  const found = await screen.findByRole('list', { name: 'Mudanças pendentes' });
  return within(found).getAllByRole('listitem');
};

function twoChanges() {
  changesState.set([
    // 15:30 in São Paulo (UTC-3) and 09:05 on the day before.
    makeChange(1, 'ana', 'Mod de exemplo', '2026-12-08T18:30:00.000Z'),
    makeChange(2, 'bea', 'Outro mod', '2026-12-07T12:05:00.000Z'),
  ]);
}

describe('PendingChanges', () => {
  it('lists each change with its author and the time of São Paulo', async () => {
    twoChanges();
    await renderWithProviders(<PendingChanges />);

    const items = await findRows();
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('ana');
    expect(items[0]).toHaveTextContent('Instalar Mod de exemplo');
    expect(items[0]).toHaveTextContent('08/12/2026 15:30');
    expect(items[1]).toHaveTextContent('bea');
    expect(items[1]).toHaveTextContent('07/12/2026 09:05');
  });

  it('says "Sistema" for a change that no person made, and Remover for a removal', async () => {
    changesState.set([
      makePendingChange({
        author: { kind: 'system' },
        intent: {
          type: 'mod.remove',
          workshopId: '1000000007',
          title: 'Mod velho',
          modIds: ['Old'],
          maps: [],
        },
      }),
    ]);
    await renderWithProviders(<PendingChanges />);

    const [item] = await findRows();
    expect(item).toHaveTextContent('Sistema');
    expect(item).toHaveTextContent('Remover Mod velho');
  });

  it('draws nothing for an empty list', async () => {
    await renderWithProviders(<PendingChanges />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(list()).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Descartar/ })).not.toBeInTheDocument();
  });

  it('shows the list to the Operador without the way to discard', async () => {
    twoChanges();
    authState.set({ state: 'active', user: { id: 7, username: 'irmao', role: 'operator' } });
    await renderWithProviders(<PendingChanges />);

    expect(await findRows()).toHaveLength(2);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Descartar/ })).not.toBeInTheDocument();
    });
    expect(rows()).toHaveLength(2);
  });

  it('discards one change without asking', async () => {
    twoChanges();
    const user = userEvent.setup();
    await renderWithProviders(<PendingChanges />);

    await user.click(
      await screen.findByRole('button', { name: 'Descartar: Instalar Mod de exemplo' }),
    );

    await waitFor(() => {
      expect(rows()).toHaveLength(1);
    });
    expect(rows()[0]).toHaveTextContent('Outro mod');
    expect(changesState.pending()).toHaveLength(1);
  });

  it('warns and redoes the list when someone already took the change', async () => {
    twoChanges();
    const user = userEvent.setup();
    await renderWithProviders(<PendingChanges />);
    const button = await screen.findByRole('button', {
      name: 'Descartar: Instalar Mod de exemplo',
    });
    // The other person discards it first.
    changesState.set(changesState.pending().filter((change) => change.id !== 1));

    await user.click(button);

    expect(await screen.findByText(/já não estava pendente/)).toBeInTheDocument();
    await waitFor(() => {
      expect(rows()).toHaveLength(1);
    });
  });

  it('asks before discarding all, with the focus on Cancelar', async () => {
    twoChanges();
    const user = userEvent.setup();
    await renderWithProviders(<PendingChanges />);

    await user.click(await screen.findByRole('button', { name: 'Descartar todas' }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('2 mudanças pendentes');
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    });
    expect(changesState.pending()).toHaveLength(2);
  });

  it('closes with Esc without discarding', async () => {
    twoChanges();
    const user = userEvent.setup();
    await renderWithProviders(<PendingChanges />);

    await user.click(await screen.findByRole('button', { name: 'Descartar todas' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(changesState.pending()).toHaveLength(2);
    expect(rows()).toHaveLength(2);
  });

  it('discards all when confirmed', async () => {
    twoChanges();
    const user = userEvent.setup();
    await renderWithProviders(<PendingChanges />);

    await user.click(await screen.findByRole('button', { name: 'Descartar todas' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Descartar todas' }));

    await waitFor(() => {
      expect(list()).not.toBeInTheDocument();
    });
    expect(changesState.pending()).toHaveLength(0);
  });

  it('shows the error inside the dialog when discarding all fails', async () => {
    twoChanges();
    server.use(
      http.post('/api/changes/discard-all', () =>
        HttpResponse.json({ code: 'INTERNAL_ERROR', message: 'x' }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    await renderWithProviders(<PendingChanges />);

    await user.click(await screen.findByRole('button', { name: 'Descartar todas' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Descartar todas' }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('reads the list again when a changes event arrives', async () => {
    twoChanges();
    const queryClient = createTestQueryClient();
    await renderWithProviders(<PendingChanges />, { queryClient });
    expect(await findRows()).toHaveLength(2);

    changesState.set([makeChange(3, 'cris', 'Terceiro mod', '2026-12-08T18:40:00.000Z')]);
    handleServerEvent({ type: 'changes', data: { pendingCount: 1 } }, queryClient);

    await waitFor(() => {
      expect(rows()[0]).toHaveTextContent('cris');
    });
  });

  it('only reads on a phone: no discard buttons', async () => {
    twoChanges();
    setViewportWidth(375);
    await renderWithProviders(<PendingChanges />);

    expect(await findRows()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Descartar/ })).not.toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    twoChanges();
    const { container } = await renderWithProviders(<PendingChangesAlert />);
    await findRows();

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('PendingChangesAlert', () => {
  it('titles the list and says when the changes take effect', async () => {
    twoChanges();
    await renderWithProviders(<PendingChangesAlert />);

    const alert = await screen.findByRole('status');
    expect(alert).toHaveTextContent('Alterações pendentes');
    expect(alert).toHaveTextContent('Valem quando o servidor desligar ou reiniciar');
    expect(within(alert).getAllByRole('listitem')).toHaveLength(2);
  });

  it('draws nothing when nothing is pending', async () => {
    await renderWithProviders(<PendingChangesAlert />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText('Alterações pendentes')).not.toBeInTheDocument();
  });
});

describe('UnappliedChangesAlert', () => {
  it('offers the action it was given, which the caller wires to the restart', async () => {
    twoChanges();
    const user = userEvent.setup();
    let calls = 0;
    await renderWithProviders(
      <UnappliedChangesAlert
        action={
          <button
            type="button"
            onClick={() => {
              calls += 1;
            }}
          >
            Reiniciar para aplicar
          </button>
        }
      />,
    );

    const alert = await screen.findByRole('status');
    expect(alert).toHaveTextContent('Pendências não aplicadas');
    await user.click(within(alert).getByRole('button', { name: 'Reiniciar para aplicar' }));
    expect(calls).toBe(1);
  });

  it('keeps the list but hides the action on a phone', async () => {
    twoChanges();
    setViewportWidth(375);
    await renderWithProviders(
      <UnappliedChangesAlert action={<button type="button">Reiniciar para aplicar</button>} />,
    );

    expect(await findRows()).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: 'Reiniciar para aplicar' }),
    ).not.toBeInTheDocument();
  });
});
