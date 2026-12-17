import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import {
  alertsState,
  autoShutdownState,
  delay,
  http,
  HttpResponse,
  makeActivityItem,
  makeActivityPage,
  makeAutoShutdownState,
  makeErrorResponse,
  makeMetricSample,
  makeMetricsHistory,
  makePendingChange,
  makePlayers,
  makePowerOperationResponse,
  makeServerState,
  makeStartFailureResponse,
  mockServerEvents,
  server,
  changesState,
  undoState,
} from '@/test/msw';
import { installMatchMedia } from '@/test/match-media';
import { renderApp } from '@/test/render-app';

// The Painel reading the real API: the sample mode is off for the whole file.
vi.mock('@/features/dashboard/config', () => ({ DASHBOARD_MOCK: false }));

// jsdom has no canvas: the chart of the library is a stand-in that only says what it was given.
vi.mock('@/features/dashboard/components/MetricsChart', () => ({
  default: ({
    model,
    range,
    label,
    describedBy,
  }: {
    model: { lines: { label: string }[]; gaps: unknown[] };
    range: string;
    label: string;
    describedBy: string;
  }) => (
    <div role="img" aria-label={label} aria-describedby={describedBy}>
      {range}: {model.lines.map((line) => line.label).join(', ')} ({model.gaps.length} periodos)
    </div>
  ),
}));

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
const metricCards = () => Array.from(document.querySelectorAll('[data-slot="metric-card"]'));
const cardOf = (label: string) => {
  const card = metricCards().find((candidate) => candidate.textContent?.startsWith(label));
  if (!card) throw new Error(`No card for ${label}`);
  return card;
};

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

  describe('the automatic shutdown', () => {
    const MINUTE_MS = 60_000;
    const switchOf = () => screen.getByRole('switch', { name: 'Desligamento automático' });
    const minutesField = () => screen.getByLabelText(/Desligar após/);
    const IDLE_TEXT = 'Quando ligar, desliga após 30 min sem jogadores.';

    // The clock of the server, 3 days behind this computer's: only `serverNow` may count the time.
    function counting(minutesLeft: number, minutes = 30) {
      const serverNow = Date.now() - 3 * 24 * 60 * MINUTE_MS;
      return makeAutoShutdownState({
        settings: { enabled: true, minutes },
        status: {
          phase: 'counting',
          startedAt: new Date(serverNow - (minutes - minutesLeft) * MINUTE_MS).toISOString(),
          until: new Date(serverNow + minutesLeft * MINUTE_MS).toISOString(),
        },
        serverNow: new Date(serverNow).toISOString(),
      });
    }

    it('never says "Ainda não ativo": the card reads the API', async () => {
      serve(ON);
      autoShutdownState.set(makeAutoShutdownState({ settings: { enabled: false, minutes: 45 } }));
      await openPainel();

      expect(await screen.findByText('Desativado')).toBeVisible();
      expect(screen.queryByText('Ainda não ativo')).toBeNull();
      expect(switchOf()).not.toBeChecked();
      expect(minutesField()).toHaveValue(45);
    });

    it('counts down from the clock of the server, whatever the clock of this computer says', async () => {
      serve(ON);
      autoShutdownState.set(counting(18));
      await openPainel();

      expect(await screen.findByText('Desliga em 18 min se ninguém entrar')).toBeVisible();
      expect(screen.getByText(/Contagem de 30 min começou às/)).toBeVisible();
    });

    it('pauses with the players online and waits with the reason, never counting', async () => {
      serve(ON, ['Jogador1']);
      autoShutdownState.set(makeAutoShutdownState({ status: { phase: 'paused' } }));
      const { stream } = await openPainel();

      expect(await screen.findByText('Pausado: 1 jogador online')).toBeVisible();

      stream.send({
        type: 'autoshutdown',
        data: makeAutoShutdownState({
          status: {
            phase: 'suspended',
            reason: 'players_unknown',
            since: new Date().toISOString(),
          },
        }),
      });

      expect(await screen.findByText('Em espera')).toBeVisible();
      expect(screen.getByText('Não foi possível confirmar quem está jogando.')).toBeVisible();
      expect(screen.queryByText(/Desliga em/)).toBeNull();
    });

    it('updates the card of the other administrator with the event, with no reload', async () => {
      serve(ON);
      const { stream } = await openPainel();
      expect(await screen.findByText(IDLE_TEXT)).toBeVisible();

      stream.send({ type: 'autoshutdown', data: counting(12) });
      expect(await screen.findByText('Desliga em 12 min se ninguém entrar')).toBeVisible();

      stream.send({
        type: 'autoshutdown',
        data: makeAutoShutdownState({ settings: { enabled: false, minutes: 60 } }),
      });
      expect(await screen.findByText('Desativado')).toBeVisible();
      expect(switchOf()).not.toBeChecked();
      expect(minutesField()).toHaveValue(60);
    });

    it('sends the switch and the minutes to the API', async () => {
      serve(ON);
      const user = userEvent.setup();
      await openPainel();
      await screen.findByText(IDLE_TEXT);

      await user.click(switchOf());
      await waitFor(() => expect(autoShutdownState.puts()).toEqual([{ enabled: false }]));
      expect(await screen.findByText('Desativado')).toBeVisible();

      await user.click(switchOf());
      await waitFor(() => expect(autoShutdownState.puts()).toHaveLength(2));
      await user.clear(minutesField());
      await user.type(minutesField(), '45');

      await waitFor(() =>
        expect(autoShutdownState.puts()).toEqual([
          { enabled: false },
          { enabled: true },
          { minutes: 45 },
        ]),
      );
      expect(minutesField()).toHaveValue(45);
    });

    it('puts the switch back and tells the error when the save fails', async () => {
      serve(ON);
      autoShutdownState.failPuts(500, 'INTERNAL_ERROR');
      const user = userEvent.setup();
      await openPainel();
      await screen.findByText(IDLE_TEXT);

      await user.click(switchOf());

      expect(
        await screen.findByText('Algo deu errado do nosso lado. Tente de novo em instantes.'),
      ).toBeVisible();
      await waitFor(() => expect(switchOf()).toBeChecked());
      expect(screen.getByText(IDLE_TEXT)).toBeVisible();
    });

    it('shows the refusal of the server in the field of the minutes', async () => {
      serve(ON);
      autoShutdownState.failPuts(400, 'AUTO_SHUTDOWN_INVALID');
      const user = userEvent.setup();
      await openPainel();
      await screen.findByText(IDLE_TEXT);

      await user.clear(minutesField());
      await user.type(minutesField(), '45');

      const message = 'Use um valor entre 10 e 240 minutos, de 5 em 5.';
      expect(await screen.findByText(message)).toBeVisible();
      expect(minutesField()).toBeInvalid();
      expect(minutesField()).toHaveAccessibleDescription(message);
    });

    describe('why the server is off', () => {
      const minutesAgo = (minutes: number) =>
        new Date(Date.now() - minutes * MINUTE_MS).toISOString();
      const offSince = (minutes: number) => ({
        status: 'off' as const,
        statusSince: minutesAgo(minutes),
      });

      it('says "desligou por inatividade" when the last stop by inactivity is that stop', async () => {
        serve(offSince(20));
        autoShutdownState.set(makeAutoShutdownState({ lastIdleStopAt: minutesAgo(21) }));
        await openPainel();

        expect(
          (await screen.findAllByText(/há 20 min · desligou por inatividade/)).length,
        ).toBeGreaterThan(0);
      });

      it('says "desligado pelo painel" when the stop is not the one by inactivity', async () => {
        serve(offSince(20));
        autoShutdownState.set(makeAutoShutdownState({ lastIdleStopAt: minutesAgo(180) }));
        await openPainel();

        expect(
          (await screen.findAllByText(/há 20 min · desligado pelo painel/)).length,
        ).toBeGreaterThan(0);
      });
    });

    it('shows the skeleton, not "Desativado", while the first answer is on its way', async () => {
      serve(ON);
      server.use(
        http.get('/api/auto-shutdown', async () => {
          await delay(150);
          return HttpResponse.json(makeAutoShutdownState());
        }),
      );
      await openPainel();

      expect(screen.getByText('Carregando o desligamento automático')).toBeInTheDocument();
      expect(screen.queryByText('Desativado')).toBeNull();
      expect(await screen.findByText(IDLE_TEXT)).toBeVisible();
      expect(screen.queryByText('Carregando o desligamento automático')).toBeNull();
    });

    it('says there is no information when the API does not answer', async () => {
      serve(ON);
      server.use(
        http.get('/api/auto-shutdown', () =>
          HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 }),
        ),
      );
      await openPainel();

      expect(await screen.findByText('Sem informação')).toBeVisible();
      expect(screen.queryByText('Ainda não ativo')).toBeNull();
      expect(switchOf()).toBeDisabled();
    });

    it('has no accessibility violation while counting and while waiting', async () => {
      serve(ON);
      autoShutdownState.set(counting(18));
      const { container, stream } = await openPainel();
      await screen.findByText('Desliga em 18 min se ninguém entrar');
      expect(await axe(container)).toHaveNoViolations();

      stream.send({
        type: 'autoshutdown',
        data: makeAutoShutdownState({
          status: { phase: 'suspended', reason: 'backup_window', since: new Date().toISOString() },
        }),
      });
      await screen.findByText('Em espera');
      expect(await axe(container)).toHaveNoViolations();
    });

    it('is one line on the phone, with the countdown, the reason and no control', async () => {
      installMatchMedia(390);
      serve(ON);
      autoShutdownState.set(counting(18));
      const { stream } = await openPainel();

      expect(await screen.findByText('Desliga em 18 min se ninguém entrar')).toBeVisible();
      expect(screen.queryByRole('switch', { name: 'Desligamento automático' })).toBeNull();
      expect(screen.queryByLabelText(/Desligar após/)).toBeNull();

      stream.send({
        type: 'autoshutdown',
        data: makeAutoShutdownState({
          status: { phase: 'suspended', reason: 'backup_window', since: new Date().toISOString() },
        }),
      });
      expect(
        await screen.findByText('Desligamento automático em espera: janela do backup'),
      ).toBeVisible();
    });
  });

  it('shows no sample data: no number is written without a measurement', async () => {
    serve(ON, ['Jogador1']);
    await openPainel();

    expect(await screen.findAllByText('Sem atualização')).toHaveLength(4);
    for (const card of metricCards()) {
      // The icon of the note is the only drawing: no line of a sparkline.
      expect(card.querySelector('path[stroke="var(--dz-text)"]')).toBeNull();
      expect(card).toHaveTextContent('—');
      expect(card.textContent).not.toMatch(/\d/);
    }

    const shortcuts = screen.getByRole('navigation', { name: 'Atalhos' });
    expect(shortcuts).not.toHaveTextContent(/há \d/);
    // The Mundo line is the file's own options, read from the server: never a made-up number.
    expect(
      await within(shortcuts).findByText(/^\d+ opções · \d+ alteradas? do padrão$/),
    ).toBeInTheDocument();

    // No invented capacity next to the count of players.
    expect(screen.queryByText(/\/ 32/)).toBeNull();
  });

  describe('the alerts', () => {
    it('shows the alerts of the API at the top, and takes them away with the event', async () => {
      alertsState.set([
        {
          kind: 'backup.failed',
          id: 'run:2026-01-09T06:00:00.000Z',
          data: {
            at: '2026-01-09T06:00:00.000Z',
            reason: 'missed',
            lastSuccessAt: '2026-01-08T06:05:00.000Z',
          },
        },
      ]);
      serve(ON);
      const { stream } = await openPainel();

      const area = screen.getByRole('complementary', { name: 'Alertas' });
      expect(await within(area).findByText('O backup falhou')).toBeInTheDocument();
      expect(area).toHaveTextContent('nenhum backup começou na janela das 03:00');

      stream.send({ type: 'alerts', data: { alerts: [] } });

      await waitFor(() => {
        expect(within(area).queryByText('O backup falhou')).not.toBeInTheDocument();
      });
    });

    it('restarts the server from "Reiniciar para aplicar" when it was started outside', async () => {
      alertsState.set([{ kind: 'changes.unapplied', id: 'changes.unapplied', data: { count: 1 } }]);
      changesState.set([makePendingChange()]);
      serve({ ...ON, externalStart: true });
      const bodies = recordPower('restart');
      const user = userEvent.setup();
      await openPainel();

      await user.click(await screen.findByRole('button', { name: 'Reiniciar para aplicar' }));

      await waitFor(() => expect(bodies).toHaveLength(1));
    });
  });

  describe('the Mods shortcut', () => {
    it('says how many mods are installed and how many will be downloaded at the next start', async () => {
      serve(ON);
      await openPainel();

      const shortcuts = screen.getByRole('navigation', { name: 'Atalhos' });
      await waitFor(() => {
        expect(within(shortcuts).getByRole('link', { name: /Mods/ })).toHaveTextContent(
          '4 instalados · 1 será baixado ao ligar',
        );
      });
    });

    it('writes a dash only while there is nothing to say', async () => {
      server.use(
        http.get('/api/mods', () =>
          HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 }),
        ),
      );
      serve(ON);
      await openPainel();

      const shortcuts = screen.getByRole('navigation', { name: 'Atalhos' });
      expect(within(shortcuts).getByRole('link', { name: /Mods/ })).toHaveTextContent('—');
    });
  });

  describe('the metrics', () => {
    it('shows the latest sample in the cards and changes it with the metrics.sample event', async () => {
      serve(ON);
      let reads = 0;
      server.use(
        http.get('/api/metrics/current', () => {
          reads += 1;
          return HttpResponse.json({ sample: makeMetricSample({ cpu: 37 }) });
        }),
      );
      const { stream } = await openPainel();

      await waitFor(() => expect(cardOf('CPU')).toHaveTextContent('37%'));
      expect(cardOf('Memória')).toHaveTextContent('3 GB / 8 GB');
      expect(cardOf('Disco')).toHaveTextContent('40 GB / 100 GB');
      expect(cardOf('Rede')).toHaveTextContent(/↑.*↓/);
      const before = reads;

      stream.send({ type: 'metrics.sample', data: makeMetricSample({ cpu: 82 }) });

      await waitFor(() => expect(cardOf('CPU')).toHaveTextContent('82%'));
      expect(reads).toBe(before);
    });

    it('says the server is off in three cards and keeps showing the disk', async () => {
      serve({ status: 'off' });
      server.use(
        http.get('/api/metrics/current', () =>
          HttpResponse.json({
            sample: makeMetricSample({
              state: 'stopped',
              cpu: null,
              memUsed: null,
              netRx: null,
              netTx: null,
            }),
          }),
        ),
      );
      await openPainel();

      await waitFor(() => expect(cardOf('Disco')).toHaveTextContent('40 GB / 100 GB'));
      for (const label of ['CPU', 'Memória', 'Rede']) {
        expect(cardOf(label)).toHaveTextContent('Servidor desligado');
        expect(cardOf(label)).toHaveTextContent('—');
      }
    });

    it('says there is no update when the sample is old or the read fails', async () => {
      serve(ON);
      server.use(
        http.get('/api/metrics/current', () =>
          HttpResponse.json({
            sample: makeMetricSample({ at: new Date(Date.now() - 60_000).toISOString() }),
          }),
        ),
      );
      await openPainel();
      expect(await screen.findAllByText('Sem atualização')).toHaveLength(4);
    });

    it('does not leave the cards loading forever when the read fails', async () => {
      serve(ON);
      server.use(
        http.get('/api/metrics/current', () =>
          HttpResponse.json(makeErrorResponse(), { status: 500 }),
        ),
      );
      await openPainel();

      expect(await screen.findAllByText('Sem atualização')).toHaveLength(4);
    });

    it('has no accessibility violation with a value or without update', async () => {
      serve(ON);
      server.use(
        http.get('/api/metrics/current', () =>
          HttpResponse.json({ sample: makeMetricSample({ cpu: 37 }) }),
        ),
      );
      const { container } = await openPainel();
      await waitFor(() => expect(cardOf('CPU')).toHaveTextContent('37%'));
      expect(await axe(container)).toHaveNoViolations();
    });
  });

  describe('the history', () => {
    it('opens on the last hour, with the text of the chart and the legend of the gaps', async () => {
      serve(ON);
      const history = {
        ...makeMetricsHistory({ cpu: (index) => (index === 3 ? 90 : 10) }),
      };
      server.use(
        http.get('/api/metrics/history', () =>
          HttpResponse.json({
            ...history,
            gaps: [
              {
                from: new Date(history.at[5]!).toISOString(),
                to: new Date(history.at[7]!).toISOString(),
                reason: 'server_off',
              },
            ],
          }),
        ),
      );
      const user = userEvent.setup();
      await openPainel();

      const chart = await screen.findByRole('img', { name: 'Histórico de CPU' });
      expect(chart).toHaveTextContent('1h: CPU (1 periodos)');
      expect(
        document.getElementById(chart.getAttribute('aria-describedby') ?? ''),
      ).toHaveTextContent(/CPU na última hora: média 17%, máximo 90%.*Servidor desligado das/);
      expect(screen.getByText('Servidor desligado ou sem dados (não é erro)')).toBeInTheDocument();
      expect(button('1 h')).toHaveAttribute('aria-pressed', 'true');

      await user.click(screen.getByRole('tab', { name: 'Rede' }));
      expect(await screen.findByRole('img', { name: 'Histórico de Rede' })).toHaveTextContent(
        'Entrada, Saída',
      );
    });

    it('reads the longer range when it is picked', async () => {
      serve(ON);
      const ranges: (string | null)[] = [];
      server.use(
        http.get('/api/metrics/history', ({ request }) => {
          const range = new URL(request.url).searchParams.get('range');
          ranges.push(range);
          return HttpResponse.json(makeMetricsHistory({ range: range === '24h' ? '24h' : '1h' }));
        }),
      );
      const user = userEvent.setup();
      await openPainel();
      await screen.findByRole('img', { name: 'Histórico de CPU' });

      await user.click(button('24 h'));

      await waitFor(() => expect(ranges).toContain('24h'));
      expect(await screen.findByRole('img', { name: 'Histórico de CPU' })).toHaveTextContent(
        '24h:',
      );
    });

    it('changes the metric with the arrow keys, as in a tab list', async () => {
      serve(ON);
      const user = userEvent.setup();
      await openPainel();
      await screen.findByRole('img', { name: 'Histórico de CPU' });

      screen.getByRole('tab', { name: 'CPU' }).focus();
      await user.keyboard('{ArrowRight}');

      expect(await screen.findByRole('img', { name: 'Histórico de Memória' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Memória' })).toHaveFocus();
    });

    it('says it could not load the history, and tries again on request', async () => {
      serve(ON);
      let fail = true;
      server.use(
        http.get('/api/metrics/history', () =>
          fail
            ? HttpResponse.json(makeErrorResponse(), { status: 500 })
            : HttpResponse.json(makeMetricsHistory()),
        ),
      );
      const user = userEvent.setup();
      await openPainel();

      expect(await screen.findByText('Não foi possível carregar o histórico.')).toBeInTheDocument();
      fail = false;
      await user.click(button('Tentar de novo'));

      expect(await screen.findByRole('img', { name: 'Histórico de CPU' })).toBeInTheDocument();
    });

    it('has no accessibility violation', async () => {
      serve(ON);
      const { container } = await openPainel();
      await screen.findByRole('img', { name: 'Histórico de CPU' });

      expect(await axe(container)).toHaveNoViolations();
    });
  });

  describe('the players', () => {
    const UNREADABLE = {
      certainty: 'unknown',
      reason: 'LOG_NOT_FOUND',
      checkedAt: '2026-12-08T12:00:00.000Z',
    };

    it('says it could not confirm who is playing instead of saying nobody is', async () => {
      serve(ON);
      server.use(http.get('/api/players', () => HttpResponse.json(UNREADABLE)));
      await openPainel();

      const card = screen.getByRole('region', { name: 'Jogadores online' });
      expect(
        await within(card).findByText('Não foi possível confirmar quem está jogando'),
      ).toBeInTheDocument();
      expect(within(card).queryByText('Ninguém online')).toBeNull();
      expect(card).toHaveTextContent('—');
    });

    it('goes back to the list when the players event confirms it', async () => {
      serve(ON);
      server.use(http.get('/api/players', () => HttpResponse.json(UNREADABLE)));
      const { stream } = await openPainel();
      const card = screen.getByRole('region', { name: 'Jogadores online' });
      await within(card).findByText('Não foi possível confirmar quem está jogando');

      stream.send({ type: 'players', data: makePlayers(['Jogador1']) });

      expect(await within(card).findByText('Jogador1')).toBeInTheDocument();
      expect(within(card).queryByText('Não foi possível confirmar quem está jogando')).toBeNull();
    });

    it('has a link to the history of the players, which opens it', async () => {
      serve(ON);
      const user = userEvent.setup();
      await openPainel();

      const card = screen.getByRole('region', { name: 'Jogadores online' });
      await user.click(within(card).getByRole('link', { name: 'Ver histórico' }));

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Histórico de jogadores' }),
      ).toBeInTheDocument();
    });

    it('has no accessibility violation when it could not confirm', async () => {
      serve(ON);
      server.use(http.get('/api/players', () => HttpResponse.json(UNREADABLE)));
      const { container } = await openPainel();
      await screen.findByText('Não foi possível confirmar quem está jogando');

      expect(await axe(container)).toHaveNoViolations();
    });
  });

  describe('the shortcut of the Atividade', () => {
    it('says the newest action the server recorded, and that there is none yet', async () => {
      serve(ON);
      await openPainel();
      const shortcuts = screen.getByRole('navigation', { name: 'Atalhos' });
      expect(await within(shortcuts).findByText('Nenhuma atividade ainda')).toBeInTheDocument();
    });

    it('reads the newest action and follows the activity event', async () => {
      serve(ON);
      let latest = makeActivityItem({
        at: new Date(Date.now() - 5 * 60_000).toISOString(),
        action: 'server.stop',
        details: { result: 'succeeded' },
      });
      server.use(http.get('/api/activity', () => HttpResponse.json(makeActivityPage([latest]))));
      const { stream } = await openPainel();
      const shortcuts = screen.getByRole('navigation', { name: 'Atalhos' });
      expect(
        await within(shortcuts).findByText(
          /Sistema desligou o servidor por inatividade · há 5 min/,
        ),
      ).toBeInTheDocument();

      latest = makeActivityItem({ action: 'server.start', details: { result: 'succeeded' } });
      stream.send({ type: 'activity', data: { id: latest.id } });

      expect(await within(shortcuts).findByText(/Sistema ligou o servidor/)).toBeInTheDocument();
      expect(within(shortcuts).getByRole('link', { name: /Atividade/ })).toHaveAttribute(
        'href',
        '/activity',
      );
    });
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

  it('offers to undo the last changes in the failure, only when there is something to undo', async () => {
    serve({ status: 'failed', step: 'loadWorld' });
    undoState.set({
      available: true,
      keys: [{ file: 'serverIni', key: 'Mods' }],
      changes: [],
      pendingCount: 0,
    });
    await openPainel();

    expect(
      await screen.findByRole('button', { name: 'Desfazer as últimas mudanças e tentar de novo' }),
    ).toBeInTheDocument();
  });

  it('says why there is nothing to undo when the last cycle had no change', async () => {
    serve({ status: 'failed', step: 'loadWorld' });
    await openPainel();

    expect(await screen.findByText(/Nenhuma mudança feita pelo dashboard/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Desfazer as últimas mudanças e tentar de novo' }),
    ).not.toBeInTheDocument();
  });

  it('warns that the connection dropped and blocks the buttons', async () => {
    serve(ON);
    const { stream } = await openPainel();

    stream.drop();

    expect(await screen.findByText('Sem conexão, tentando reconectar')).toBeInTheDocument();
    expect(button('Desligar')).toHaveAttribute('aria-disabled', 'true');
  });

  describe('on a phone', () => {
    it('writes why Desligar and Reiniciar are unavailable', async () => {
      installMatchMedia(390);
      serve({ ...ON, backup: { running: true, since: '2026-12-08T11:55:00.000Z' } });
      await openPainel();

      expect(await screen.findByText(/Backup em andamento/)).toBeInTheDocument();
      expect(button('Desligar servidor')).toHaveAttribute('aria-disabled', 'true');
      expect(button('Reiniciar')).toHaveAttribute('aria-disabled', 'true');
    });

    it('restarts from the sheet with the same request as the computer', async () => {
      installMatchMedia(390);
      serve(ON);
      const bodies = recordPower('restart');
      const user = userEvent.setup();
      await openPainel();

      await user.click(button('Reiniciar'));
      const sheet = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
      expect(bodies).toHaveLength(0);
      await user.click(within(sheet).getByRole('button', { name: /^Reiniciar/ }));

      await waitFor(() => expect(bodies).toEqual([{ confirmPlayersOnline: true }]));
    });

    it('keeps the restart sheet open and shows the error when the server refuses', async () => {
      installMatchMedia(390);
      serve(ON);
      server.use(
        http.post('/api/server/restart', () =>
          HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 }),
        ),
      );
      const user = userEvent.setup();
      await openPainel();

      await user.click(button('Reiniciar'));
      const sheet = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
      await user.click(within(sheet).getByRole('button', { name: /^Reiniciar/ }));

      expect(await within(sheet).findByRole('alert')).toHaveTextContent(
        'Algo deu errado do nosso lado. Tente de novo em instantes.',
      );
      expect(screen.getByRole('dialog', { name: 'Reiniciar o servidor?' })).toBeVisible();
    });

    it('reads why the start failed, with the lines and a pointer to undo on the computer', async () => {
      installMatchMedia(390);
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
      expect(
        screen.getByText('O servidor não terminou de ligar em 10 minutos'),
      ).toBeInTheDocument();
      expect(screen.getByText('Para desfazer as mudanças, use o computador.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Desfazer/ })).not.toBeInTheDocument();
      expect(button('Ligar servidor')).toBeInTheDocument();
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
