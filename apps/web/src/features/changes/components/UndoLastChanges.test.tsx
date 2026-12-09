import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import {
  BAD_PASSWORD_SUFFIX,
  http,
  HttpResponse,
  makeErrorResponse,
  server,
  undoState,
} from '@/test/msw';
import { renderWithProviders } from '@/test/render';

import { UndoLastChanges } from './UndoLastChanges';

const BUTTON = 'Desfazer as últimas mudanças e tentar de novo';
const PASSWORD = 'senha-certa-falsa';

function somethingToUndo() {
  undoState.set({
    available: true,
    keys: [
      { file: 'serverIni', key: 'Mods' },
      { file: 'serverIni', key: 'WorkshopItems' },
    ],
    changes: [
      {
        id: 1,
        intent: {
          type: 'mod.install',
          workshopId: '1000000001',
          title: 'Mod de exemplo',
          modIds: ['Sample'],
          maps: [],
          requires: [],
        },
        author: { kind: 'user', id: 1, name: 'ana' },
        appliedAt: '2026-12-08T18:30:00.000Z',
      },
    ],
    pendingCount: 2,
  });
}

async function openDialog() {
  const user = userEvent.setup();
  await renderWithProviders(<UndoLastChanges />);
  await user.click(await screen.findByRole('button', { name: BUTTON }));
  const dialog = await screen.findByRole('dialog');
  return { user, dialog };
}

describe('UndoLastChanges', () => {
  it('has no button, and says why, when the last cycle had no change from the dashboard', async () => {
    await renderWithProviders(<UndoLastChanges />);

    expect(await screen.findByText(/Nenhuma mudança feita pelo dashboard/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument();
  });

  it('asks for the password with a summary of what goes back and how many pending ride along', async () => {
    somethingToUndo();
    const { dialog } = await openDialog();

    expect(dialog).toHaveTextContent('Instalar Mod de exemplo (ana)');
    expect(dialog).toHaveTextContent('Mods, Workshop IDs');
    expect(dialog).toHaveTextContent('Mais 2 mudanças pendentes serão aplicadas ao ligar');
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Sua senha')).toHaveFocus();
    });
  });

  it('shows a wrong password inside the dialog, which stays open', async () => {
    somethingToUndo();
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText('Sua senha'), `x${BAD_PASSWORD_SUFFIX}`);
    await user.click(within(dialog).getByRole('button', { name: 'Desfazer e tentar de novo' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Senha incorreta');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('sends the password in the body and closes the dialog when it is right', async () => {
    somethingToUndo();
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText('Sua senha'), PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Desfazer e tentar de novo' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(undoState.bodies()).toEqual([{ password: PASSWORD }]);
  });

  it('closes the dialog and tells until when the account is locked', async () => {
    somethingToUndo();
    const lockedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
    server.use(
      http.post('/api/changes/undo', () =>
        HttpResponse.json(makeErrorResponse({ code: 'ACCOUNT_LOCKED', details: { lockedUntil } }), {
          status: 423,
        }),
      ),
    );
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText('Sua senha'), PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Desfazer e tentar de novo' }));

    expect(await screen.findByText('Conta bloqueada por enquanto')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('shows the translated message when another operation is running', async () => {
    somethingToUndo();
    server.use(
      http.post('/api/changes/undo', () =>
        HttpResponse.json(makeErrorResponse({ code: 'SERVER_BUSY' }), { status: 409 }),
      ),
    );
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText('Sua senha'), PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Desfazer e tentar de novo' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Outra operação no servidor já está em andamento',
    );
  });

  it('has no accessibility violations', async () => {
    somethingToUndo();
    const { dialog } = await openDialog();

    expect(await axe(dialog)).toHaveNoViolations();
  });
});
