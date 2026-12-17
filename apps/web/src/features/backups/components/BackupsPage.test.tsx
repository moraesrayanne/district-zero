import type { BackupRun, BackupRunReason, BackupsResponse } from '@dz/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { handleServerEvent } from '@/app/server-events';
import { axe } from '@/test/axe';
import { backupsState } from '@/test/msw/handlers/backups';
import { makeErrorResponse, makeMetricSample } from '@/test/msw/factories';
import { server } from '@/test/msw/server';
import { createTestQueryClient, renderWithProviders } from '@/test/render';

import { REASON_TEXT } from '../reasons';

import { BackupsPage } from './BackupsPage';

const NOW = '2026-12-10T15:00:00.000Z';

const run = (day: number, overrides: Partial<BackupRun> = {}): BackupRun => ({
  startedAt: `2026-12-${String(day).padStart(2, '0')}T06:00:01.000Z`,
  status: 'success',
  finishedAt: `2026-12-${String(day).padStart(2, '0')}T06:04:00.000Z`,
  reason: null,
  sizeBytes: 2_469_606_195,
  origin: 'scheduled',
  removed: false,
  ...overrides,
});

const serve = (runs: BackupRun[], historyAvailable = true) => {
  const response: BackupsResponse = {
    runs,
    serverNow: NOW,
    historyAvailable,
    request: null,
    nextRequestAt: null,
  };
  backupsState.set(response);
};

const WEEK = [run(9), run(8), run(7)];

describe('BackupsPage', () => {
  it('shows the list, newest first, with the schedule and no way to restore or delete', async () => {
    serve(WEEK);
    await renderWithProviders(<BackupsPage />);

    const table = await screen.findByRole('table', { name: 'Backups' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent('Ontem, 03:00');
    expect(rows[1]).toHaveTextContent('2,3 GB');
    expect(rows[1]).toHaveTextContent('Automático');
    expect(rows[1]).toHaveTextContent('Concluído');
    expect(rows[2]).toHaveTextContent('08 dez, 03:00');
    expect(screen.getByRole('heading', { level: 1, name: 'Backups' })).toBeInTheDocument();
    expect(screen.getByText('Automático todo dia às 03:00')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /restaurar|excluir|apagar/i })).toBeNull();
  });

  it('shows the failure of today above the table, with the reason in Portuguese', async () => {
    serve([run(10, { status: 'failure', reason: 'restic_failed', sizeBytes: null }), ...WEEK]);
    await renderWithProviders(<BackupsPage />);

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('O backup de hoje falhou');
    expect(banner).toHaveTextContent('Hoje, 03:00 · O envio da cópia falhou.');
    const table = screen.getByRole('table', { name: 'Backups' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent(
      'Falhou · o envio da cópia falhou',
    );
  });

  it.each(Object.entries(REASON_TEXT) as [BackupRunReason, string][])(
    'writes the reason %s',
    async (reason, text) => {
      serve([run(10, { status: 'failure', reason, sizeBytes: null })]);
      await renderWithProviders(<BackupsPage />);

      expect(await screen.findByText(`Falhou · ${text}`)).toBeInTheDocument();
    },
  );

  it('shows a backup that did not start as a failure of the day', async () => {
    serve([
      run(10, { status: 'missed', reason: 'missed', finishedAt: null, sizeBytes: null }),
      ...WEEK,
    ]);
    await renderWithProviders(<BackupsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Hoje, 03:00 · O backup não começou no horário.',
    );
  });

  it('calls an older failure "o último backup"', async () => {
    serve([run(9, { status: 'failure', reason: 'unknown', sizeBytes: null })]);
    await renderWithProviders(<BackupsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('O último backup falhou');
  });

  it('shows the backup of today as running, without the failure banner', async () => {
    serve([run(10, { status: 'running', finishedAt: null, sizeBytes: null }), ...WEEK]);
    await renderWithProviders(<BackupsPage />);

    expect(await screen.findByText('Em andamento')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reads the list again when the alerts event arrives, and the run becomes done', async () => {
    serve([run(10, { status: 'running', finishedAt: null, sizeBytes: null }), ...WEEK]);
    const queryClient = createTestQueryClient();
    await renderWithProviders(<BackupsPage />, { queryClient });
    await screen.findByText('Em andamento');

    serve([run(10), ...WEEK]);
    handleServerEvent({ type: 'alerts', data: { alerts: [] } }, queryClient);

    await waitFor(() => expect(screen.queryByText('Em andamento')).not.toBeInTheDocument());
    expect(
      within(screen.getByRole('table', { name: 'Backups' })).getAllByRole('row')[1],
    ).toHaveTextContent('Concluído');
  });

  it('marks a removed backup without a size and without saying it exists', async () => {
    serve([run(9), run(2, { removed: true })]);
    await renderWithProviders(<BackupsPage />);

    const table = await screen.findByRole('table', { name: 'Backups' });
    const removed = within(table).getAllByRole('row')[2];
    expect(removed).toHaveTextContent('Removido pela retenção');
    expect(removed).not.toHaveTextContent('Concluído');
    expect(removed).not.toHaveTextContent('GB');
  });

  it('shows the disk of the server when the API has a sample', async () => {
    serve(WEEK);
    server.use(
      http.get('/api/metrics/current', () =>
        HttpResponse.json({
          sample: makeMetricSample({ diskUsed: 41 * 1024 ** 3, diskTotal: 80 * 1024 ** 3 }),
        }),
      ),
    );
    await renderWithProviders(<BackupsPage />);

    expect(await screen.findByText('Disco: 41 GB de 80 GB')).toBeInTheDocument();
    expect(screen.queryByText(/guarda os últimos/)).not.toBeInTheDocument();
    expect(screen.queryByText(/backups usam/)).not.toBeInTheDocument();
  });

  it('says that the history starts after the next run when the script does not write it yet', async () => {
    serve([run(9)], false);
    await renderWithProviders(<BackupsPage />);

    expect(
      await screen.findByText('O histórico completo começa depois da próxima execução do backup.'),
    ).toBeInTheDocument();
  });

  it('says there is no backup yet', async () => {
    serve([], false);
    await renderWithProviders(<BackupsPage />);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Nenhum backup ainda' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows a skeleton while loading', async () => {
    server.use(
      http.get('/api/backups', async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return HttpResponse.json({
          runs: [],
          serverNow: NOW,
          historyAvailable: true,
          request: null,
          nextRequestAt: null,
        });
      }),
    );
    await renderWithProviders(<BackupsPage />);

    expect(screen.getByRole('status', { name: 'Carregando os backups' })).toBeInTheDocument();
    await screen.findByRole('heading', { level: 2, name: 'Nenhum backup ainda' });
  });

  it('offers to try again when the list cannot be read', async () => {
    server.use(
      http.get('/api/backups', () =>
        HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 }),
      ),
    );
    await renderWithProviders(<BackupsPage />);

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Não foi possível carregar os backups',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });

  it.each([
    [
      'the list',
      () =>
        serve([
          run(10, { status: 'failure', reason: 'unknown', sizeBytes: null }),
          ...WEEK,
          run(2, { removed: true }),
        ]),
    ],
    [
      'the running state',
      () =>
        serve([run(10, { status: 'running', finishedAt: null, sizeBytes: null }), ...WEEK], false),
    ],
    ['the empty state', () => serve([])],
  ])('has no accessibility violations: %s', async (_name, arrange) => {
    arrange();
    const { container } = await renderWithProviders(<BackupsPage />);
    await screen.findByRole('heading', { level: 1, name: 'Backups' });
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());

    expect(await axe(container)).toHaveNoViolations();
  });
});
