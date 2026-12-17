import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { setViewportWidth } from '@/test/match-media';
import { changesState, makePendingChange, undoState } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { renderApp } from '@/test/render-app';

import { PendingChanges } from './PendingChanges';
import { UndoLastChanges } from './UndoLastChanges';

// The Painel of the real server: the menu badge and the shortcut ask the API.
vi.mock('@/features/dashboard/config', () => ({ DASHBOARD_MOCK: false }));

const option = (id: number, name: string, previousText: string, valueText: string) =>
  makePendingChange({
    id,
    author: { kind: 'user', id: 2, name: 'Jack' },
    intent: {
      type: 'sandbox.set',
      key: `Key${id}`,
      value: id,
      expectedPrevious: 0,
      name,
      previousText,
      valueText,
    },
  });

function mixed() {
  changesState.set([
    option(1, 'Nível de população', 'Normal', 'Baixa'),
    makePendingChange({ id: 2, author: { kind: 'user', id: 1, name: 'Ray' } }),
    option(3, 'Duração da noite', 'Normal', 'Longa'),
  ]);
}

describe('the options of the Mundo among the pending changes', () => {
  it('lists mods and options together, each with its author, with no Workshop ID on an option', async () => {
    mixed();
    await renderWithProviders(<PendingChanges />);

    const rows = within(
      await screen.findByRole('list', { name: 'Mudanças pendentes' }),
    ).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Jack');
    expect(rows[0]).toHaveTextContent('Mudar Nível de população: Normal para Baixa');
    expect(rows[0]).not.toHaveTextContent(/\d{10}/);
    expect(rows[1]).toHaveTextContent('Ray');
    expect(rows[1]).toHaveTextContent('Instalar Mod de exemplo');
    expect(rows[2]).toHaveTextContent('Mudar Duração da noite: Normal para Longa');
  });

  it('only reads the list on the phone', async () => {
    setViewportWidth(375);
    mixed();
    await renderWithProviders(<PendingChanges />);

    await screen.findByRole('list', { name: 'Mudanças pendentes' });
    expect(screen.queryByRole('button', { name: /Descartar/ })).not.toBeInTheDocument();
  });

  it('has no accessibility violations in the list', async () => {
    mixed();
    const { container } = await renderWithProviders(<PendingChanges />);
    await screen.findByRole('list', { name: 'Mudanças pendentes' });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the keys of both files in the preview of the undo, by the names of the options', async () => {
    undoState.set({
      available: true,
      keys: [
        { file: 'serverIni', key: 'Mods' },
        { file: 'sandboxVars', key: 'Key1' },
      ],
      changes: [
        {
          id: 1,
          intent: {
            type: 'sandbox.set',
            key: 'Key1',
            value: 1,
            expectedPrevious: 0,
            name: 'Nível de população',
            previousText: 'Normal',
            valueText: 'Baixa',
          },
          author: { kind: 'user', id: 2, name: 'Jack' },
          appliedAt: '2026-12-08T18:30:00.000Z',
        },
        {
          id: 2,
          intent: {
            type: 'mod.install',
            workshopId: '1000000001',
            title: 'Mod de exemplo',
            modIds: ['Sample'],
            maps: [],
            requires: [],
          },
          author: { kind: 'user', id: 1, name: 'Ray' },
          appliedAt: '2026-12-08T18:30:00.000Z',
        },
      ],
      pendingCount: 0,
    });
    const user = userEvent.setup();
    await renderWithProviders(<UndoLastChanges />);
    await user.click(
      await screen.findByRole('button', { name: 'Desfazer as últimas mudanças e tentar de novo' }),
    );
    const dialog = await screen.findByRole('dialog');

    expect(dialog).toHaveTextContent('Mudar Nível de população: Normal para Baixa (Jack)');
    expect(dialog).toHaveTextContent('Instalar Mod de exemplo (Ray)');
    expect(dialog).toHaveTextContent('As linhas de Mods, opções do mundo voltam');
    expect(await axe(dialog)).toHaveNoViolations();
  });

  it('counts only the options of the Mundo on the badge of the menu and on the shortcut', async () => {
    mixed();
    await renderApp('/');

    const menu = await screen.findByRole('navigation', { name: 'Principal' });
    await waitFor(
      () => {
        const mundo = within(menu)
          .getAllByRole('link')
          .find((link) => link.getAttribute('href') === '/world');
        expect(mundo).toHaveTextContent('2 mudanças pendentes');
      },
      { timeout: 4000 },
    );

    const shortcuts = await screen.findByRole('navigation', { name: 'Atalhos' });
    expect(
      await within(shortcuts).findByText(/alteradas do padrão · 2 pendentes/, undefined, {
        timeout: 4000,
      }),
    ).toBeInTheDocument();
    expect(within(shortcuts).getByText(/^330 opções · 2 alteradas/)).toBeInTheDocument();
  });
});
