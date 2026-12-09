import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  http,
  HttpResponse,
  makeErrorResponse,
  makePlayers,
  makePowerOperationResponse,
  makeServerState,
  makeStartFailureResponse,
  mockServerEvents,
  server,
} from '@/test/msw';
import { installMatchMedia } from '@/test/match-media';
import { renderApp } from '@/test/render-app';

// The Painel reading the real API: the sample mode is off for the whole file.
vi.mock('@/features/dashboard/config', () => ({ DASHBOARD_MOCK: false }));

// The durations count from the clock of the computer: the instants are relative to the real now.
const HOUR_MS = 3_600_000;
const ON = {
  status: 'on',
  step: 'ready',
  onlineSince: new Date(Date.now() - 2 * HOUR_MS).toISOString(),
  observedAt: new Date(Date.now() - 2 * HOUR_MS).toISOString(),
} as const;

function serve(state: Parameters<typeof makeServerState>[0], names: string[] = []) {
  server.use(
    http.get('/api/server', () => HttpResponse.json(makeServerState(state))),
    http.get('/api/players', () => HttpResponse.json(makePlayers(names))),
  );
}

// Records the body of every POST to a power route.
function recordPower(route: 'start' | 'stop' | 'restart') {
  const bodies: unknown[] = [];
  server.use(
    http.post(`/api/server/${route}`, async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json(makePowerOperationResponse(), { status: 202 });
    }),
  );
  return bodies;
}

async function openPainel() {
  const stream = mockServerEvents();
  const view = await renderApp('/');
  await screen.findByText('Jogadores online', {}, { timeout: 5000 });
  await stream.waitForConnection();
  return { stream, ...view };
}

const button = (name: string) => screen.getByRole('button', { name });

describe('the Painel with the real server', () => {
  it('shows the state, the version and starts the server with an empty body', async () => {
    serve({ game: { buildId: '1000001', branch: null, updatedAt: '2026-12-05T20:00:00.000Z' } });
    const bodies = recordPower('start');
    const user = userEvent.setup();
    await openPainel();

    expect(screen.getAllByText('Desligado').length).toBeGreaterThan(0);
    expect(screen.getByText('build 1000001')).toBeInTheDocument();
    await user.click(button('Ligar'));

    await waitFor(() => expect(bodies).toEqual([{}]));
  });

  it('says the automatic shutdown is not active yet, with no invented time or control', async () => {
    serve(ON);
    await openPainel();

    expect(screen.getByText('Ainda não ativo')).toBeInTheDocument();
    expect(screen.queryByText(/Desliga em/)).toBeNull();
    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).toBeDisabled();
  });

  it('shows no sample data: metrics, history and shortcuts have nothing to say yet', async () => {
    serve(ON, ['Jogador1']);
    await openPainel();

    const cards = Array.from(document.querySelectorAll('[data-slot="metric-card"]'));
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(card.querySelector('svg')).toBeNull();
      expect(card).toHaveTextContent('—');
      expect(card.textContent).not.toMatch(/\d/);
    }

    const history = screen.getByRole('region', { name: 'Histórico' });
    expect(within(history).getByText('Em breve')).toBeInTheDocument();
    expect(within(history).queryByRole('tab')).toBeNull();
    expect(history.querySelector('svg')).toBeNull();

    const shortcuts = screen.getByRole('navigation', { name: 'Atalhos' });
    expect(shortcuts).not.toHaveTextContent(/instalados|opções|há \d/);

    // No invented capacity next to the count of players.
    expect(screen.queryByText(/\/ 32/)).toBeNull();
  });

  it('says the version is unknown while the game was never read', async () => {
    serve({ game: null });
    await openPainel();

    expect(screen.getByText('Versão desconhecida')).toBeInTheDocument();
  });

  it('shows the uptime as approximate when only the container start is known', async () => {
    serve({ ...ON, onlineSinceApprox: true });
    await openPainel();

    expect(await screen.findByText(/há cerca de 2 h/)).toBeInTheDocument();
  });

  it('changes the badge with the server.state event, with no new read of the state', async () => {
    serve({});
    let reads = 0;
    server.use(
      http.get('/api/server', () => {
        reads += 1;
        return HttpResponse.json(makeServerState());
      }),
    );
    const { stream } = await openPainel();
    const before = reads;

    stream.send({
      type: 'server.state',
      data: makeServerState({ status: 'starting', step: 'loadWorld' }),
    });

    await waitFor(() => expect(screen.getAllByText('Ligando').length).toBeGreaterThan(0));
    expect(reads).toBe(before);
    expect(document.querySelector('[aria-current="step"]')).not.toBeNull();
  });

  it('moves the current step with the server.progress event', async () => {
    serve({ status: 'updating', step: 'update' });
    const { stream } = await openPainel();
    expect(document.querySelector('[aria-current="step"]')).toHaveTextContent(/atualiza/i);

    stream.send({ type: 'server.progress', data: { step: 'loadWorld', percent: 40 } });

    await waitFor(() =>
      expect(document.querySelector('[aria-current="step"]')).not.toHaveTextContent(/atualiza/i),
    );
  });

  it('lists who is playing before stopping, and confirms with the flag on', async () => {
    serve(ON, ['Jogador1', 'Jogador2']);
    const bodies = recordPower('stop');
    const user = userEvent.setup();
    await openPainel();

    await user.click(button('Desligar'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Jogador1')).toBeInTheDocument();
    expect(within(dialog).getByText('Jogador2')).toBeInTheDocument();
    expect(bodies).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Desligar mesmo assim' }));

    await waitFor(() => expect(bodies).toEqual([{ confirmPlayersOnline: true }]));
  });

  it('stops with nobody online without a dialog, asking the server not to skip the check', async () => {
    serve(ON);
    const bodies = recordPower('stop');
    const user = userEvent.setup();
    await openPainel();

    await user.click(button('Desligar'));

    await waitFor(() => expect(bodies).toEqual([{ confirmPlayersOnline: false }]));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the dialog with the names the server saw when it answers PLAYERS_ONLINE', async () => {
    serve(ON);
    const bodies: unknown[] = [];
    server.use(
      http.post('/api/server/stop', async ({ request }) => {
        const body = (await request.json()) as { confirmPlayersOnline: boolean };
        bodies.push(body);
        if (body.confirmPlayersOnline) {
          return HttpResponse.json(makePowerOperationResponse(), { status: 202 });
        }
        return HttpResponse.json(
          makeErrorResponse({
            code: 'PLAYERS_ONLINE',
            details: { players: makePlayers(['Bea']) },
          }),
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    await openPainel();

    await user.click(button('Desligar'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Bea')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Desligar mesmo assim' }));

    await waitFor(() =>
      expect(bodies).toEqual([{ confirmPlayersOnline: false }, { confirmPlayersOnline: true }]),
    );
  });

  it('says it could not confirm who is playing when the list is unknown', async () => {
    serve(ON);
    server.use(
      http.post('/api/server/stop', () =>
        HttpResponse.json(
          makeErrorResponse({
            code: 'PLAYERS_ONLINE',
            details: {
              players: {
                certainty: 'unknown',
                reason: 'LOG_NOT_FOUND',
                checkedAt: '2026-12-08T12:00:00.000Z',
              },
            },
          }),
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    await openPainel();

    await user.click(button('Desligar'));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Não foi possível confirmar quem está jogando/)).toBeVisible();
  });

  it('tells the state moved when it changes under an open dialog, and only offers to close', async () => {
    serve(ON, ['Jogador1']);
    const user = userEvent.setup();
    const { stream } = await openPainel();
    await user.click(button('Desligar'));
    const dialog = await screen.findByRole('dialog');

    stream.send({ type: 'server.state', data: makeServerState({ status: 'off' }) });

    expect(await within(dialog).findByText('O estado do servidor mudou.')).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Desligar mesmo assim' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the buttons unavailable, with the reason written, while a backup runs', async () => {
    serve({ ...ON, backup: { running: true, since: '2026-12-08T11:55:00.000Z' } });
    await openPainel();

    expect(await screen.findByText(/Backup em andamento/)).toBeInTheDocument();
    expect(button('Desligar')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Reiniciar')).toHaveAttribute('aria-disabled', 'true');
  });

  it('says who is stopping the server', async () => {
    serve({
      status: 'stopping',
      operation: {
        id: 3,
        kind: 'stop',
        step: 'waiting_stopped',
        requestedBy: { kind: 'user', id: 2, name: 'Ana' },
        startedAt: '2026-12-08T11:59:00.000Z',
      },
    });
    await openPainel();

    expect(await screen.findByText('Ana está desligando o servidor')).toBeInTheDocument();
  });

  it('shows the strip of the simulation, and the reasons the writes are blocked', async () => {
    serve({
      simulated: true,
      writes: { blocked: true, reasons: [{ dir: 'server', reason: 'NOT_WRITABLE' }] },
    });
    await openPainel();

    expect(
      await screen.findByText('Simulação: nenhum servidor real está sendo controlado'),
    ).toBeInTheDocument();
    expect(screen.getByText('Gravações bloqueadas')).toBeInTheDocument();
    expect(screen.getByText(/configurações do servidor: não dá para gravar/)).toBeInTheDocument();
  });

  it('shows the last lines of the log when the start failed', async () => {
    serve({ status: 'failed', step: 'loadWorld' });
    server.use(
      http.get('/api/server/start-failure', () =>
        HttpResponse.json(
          makeStartFailureResponse({
            failure: {
              reason: 'timeout',
              attemptStartedAt: '2026-12-08T11:40:00.000Z',
              failedAt: '2026-12-08T11:50:00.000Z',
              timeoutMinutes: 10,
              lines: ['Loading world stopped here'],
              truncated: false,
            },
          }),
        ),
      ),
    );
    await openPainel();

    expect(await screen.findByText('Loading world stopped here')).toBeInTheDocument();
  });

  it('warns that the connection dropped and blocks the buttons', async () => {
    serve(ON);
    const { stream } = await openPainel();

    stream.drop();

    expect(await screen.findByText('Sem conexão, tentando reconectar')).toBeInTheDocument();
    expect(button('Desligar')).toHaveAttribute('aria-disabled', 'true');
  });

  describe('on a phone', () => {
    it('writes why Desligar is unavailable, and never offers Reiniciar', async () => {
      installMatchMedia(390);
      serve({ ...ON, backup: { running: true, since: '2026-12-08T11:55:00.000Z' } });
      await openPainel();

      expect(await screen.findByText(/Backup em andamento/)).toBeInTheDocument();
      expect(button('Desligar servidor')).toHaveAttribute('aria-disabled', 'true');
      expect(screen.queryByRole('button', { name: /Reiniciar/ })).not.toBeInTheDocument();
    });

    it('blocks the button and warns when the connection drops', async () => {
      installMatchMedia(390);
      serve(ON);
      const { stream } = await openPainel();

      stream.drop();

      expect(await screen.findByText('Sem conexão, tentando reconectar')).toBeInTheDocument();
      expect(button('Desligar servidor')).toHaveAttribute('aria-disabled', 'true');
    });
  });
});
