import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { ERROR_MESSAGES } from '@/shared/api/errors';
import { axe } from '@/test/axe';
import { makeErrorResponse, makeServerState } from '@/test/msw/factories';
import { server } from '@/test/msw/server';
import { renderWithProviders } from '@/test/render';

import { CreateBackupButton } from './CreateBackupButton';

const FREE = { running: false, requestPending: false, nextRequestAt: null };

const serverIs = (status: 'off' | 'on') =>
  server.use(http.get('/api/server', () => HttpResponse.json(makeServerState({ status }))));

const ask = (answer: () => Response) => server.use(http.post('/api/backups', () => answer()));

describe('CreateBackupButton', () => {
  it('asks for confirmation and then sends the request', async () => {
    let asked = 0;
    server.use(
      http.post('/api/backups', () => {
        asked += 1;
        return HttpResponse.json(
          { requestedAt: '2026-12-10T15:00:00.000Z', state: 'requested' },
          { status: 202 },
        );
      }),
    );
    const user = userEvent.setup();
    await renderWithProviders(<CreateBackupButton view={FREE} />);

    await user.click(await screen.findByRole('button', { name: 'Criar backup agora' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'O backup leva alguns minutos e o servidor precisa estar desligado',
    );
    expect(asked).toBe(0);
    expect(await axe(dialog)).toHaveNoViolations();

    await user.click(screen.getByRole('button', { name: 'Criar backup' }));

    await waitFor(() => {
      expect(asked).toBe(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Criar backup agora' })).toHaveFocus();
  });

  it('sends nothing when the person cancels', async () => {
    let asked = 0;
    server.use(
      http.post('/api/backups', () => {
        asked += 1;
        return HttpResponse.json({}, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    await renderWithProviders(<CreateBackupButton view={FREE} />);

    await user.click(await screen.findByRole('button', { name: 'Criar backup agora' }));
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it.each([
    ['a backup is running', { ...FREE, running: true }, 'Há um backup em andamento.'],
    ['a request waits', { ...FREE, requestPending: true }, 'Aguardando o início do backup.'],
    [
      'the interval did not end',
      { ...FREE, nextRequestAt: '2026-12-10T16:30:00.000Z' },
      'O próximo backup pode ser pedido às 13:30.',
    ],
  ])('is disabled, and says why in text, when %s', async (_, view, text) => {
    const user = userEvent.setup();
    await renderWithProviders(<CreateBackupButton view={view} />);

    const button = await screen.findByRole('button', { name: 'Criar backup agora' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription(text);
    await user.click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is disabled while the server is on', async () => {
    serverIs('on');
    await renderWithProviders(<CreateBackupButton view={FREE} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Criar backup agora' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });
    expect(screen.getByText('Desligue o servidor para criar um backup.')).toBeInTheDocument();
  });

  it.each([
    ['BACKUP_TOO_SOON', 429],
    ['BACKUP_ALREADY_REQUESTED', 409],
    ['INVALID_SERVER_STATE', 409],
    ['BACKUP_RUNNING', 409],
  ] as const)('keeps the dialog open and shows the error %s', async (code, status) => {
    ask(() => HttpResponse.json(makeErrorResponse({ code }), { status }));
    const user = userEvent.setup();
    await renderWithProviders(<CreateBackupButton view={FREE} />);

    await user.click(await screen.findByRole('button', { name: 'Criar backup agora' }));
    await user.click(await screen.findByRole('button', { name: 'Criar backup' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(ERROR_MESSAGES[code]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
