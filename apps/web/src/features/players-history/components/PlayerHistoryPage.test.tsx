import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JsonBodyType } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import {
  http,
  HttpResponse,
  makeErrorResponse,
  makePlayerHistoryPage,
  makePlayerSession,
  server,
} from '@/test/msw';
import { renderApp } from '@/test/render-app';

vi.mock('@/features/dashboard/config', () => ({ DASHBOARD_MOCK: false }));

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function serve(pages: (params: URLSearchParams) => JsonBodyType) {
  server.use(
    http.get('/api/players/history', ({ request }) =>
      HttpResponse.json(pages(new URL(request.url).searchParams)),
    ),
  );
}

async function openHistory() {
  const view = await renderApp('/players/history');
  await screen.findByRole(
    'heading',
    { level: 1, name: 'Histórico de jogadores' },
    { timeout: 5000 },
  );
  return view;
}

const main = () => screen.getByRole('main');
const findVisits = () => within(main()).findAllByRole('listitem');

describe('the Histórico de jogadores screen', () => {
  it('lists who came in and when, by day, with the leave or "online agora"', async () => {
    serve(() =>
      makePlayerHistoryPage([
        makePlayerSession({ name: 'Jogador2', joinedAt: ago(10 * MINUTE_MS) }),
        makePlayerSession({
          name: 'Jogador1',
          joinedAt: ago(3 * HOUR_MS),
          leftAt: ago(2 * HOUR_MS),
        }),
      ]),
    );
    await openHistory();

    const [online, left] = await findVisits();
    expect(online).toHaveTextContent('Jogador2');
    expect(online).toHaveTextContent('online agora');
    expect(online).toHaveTextContent('há 10 min');
    expect(left).toHaveTextContent('Jogador1');
    expect(left).not.toHaveTextContent('online agora');
    expect(left).toHaveTextContent('1 h');
    expect(left?.querySelectorAll('time')).toHaveLength(2);
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent(/^Hoje · /);
  });

  it('writes the hours of Brasília and groups them by the day of Brasília', async () => {
    serve(() =>
      makePlayerHistoryPage([
        makePlayerSession({
          joinedAt: '2026-12-06T03:30:00.000Z',
          leftAt: '2026-12-06T04:00:00.000Z',
        }),
        makePlayerSession({
          joinedAt: '2026-12-06T01:30:00.000Z',
          leftAt: '2026-12-06T02:00:00.000Z',
        }),
      ]),
    );
    await openHistory();

    const days = (await within(main()).findAllByRole('region')).filter((section) =>
      section.querySelector('h2'),
    );
    expect(days.map((day) => day.querySelector('h2')?.textContent)).toEqual([
      expect.stringMatching(/domingo, 06 dez/),
      expect.stringMatching(/sábado, 05 dez/),
    ]);
    expect(within(days[0] as HTMLElement).getByText(/00:30/)).toBeInTheDocument();
    expect(within(days[1] as HTMLElement).getByText(/22:30/)).toBeInTheDocument();
  });

  it('says when a visit ended on another day', async () => {
    serve(() =>
      makePlayerHistoryPage([
        makePlayerSession({
          joinedAt: '2026-12-05T23:00:00.000Z',
          leftAt: '2026-12-06T05:00:00.000Z',
        }),
      ]),
    );
    await openHistory();

    const [row] = await findVisits();
    expect(row).toHaveTextContent('06/12/2026 02:00');
  });

  it('says how long the data is kept, and that there is no IP and no Steam identifier', async () => {
    serve(() => ({ ...makePlayerHistoryPage(), retentionDays: 60 }));
    await openHistory();

    expect(
      await screen.findByText(/Guardamos 60 dias: só o nome no jogo e os horários/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Não guardamos o endereço IP nem o identificador da Steam/),
    ).toBeInTheDocument();
  });

  it('shows the empty state when nobody came in the period', async () => {
    await openHistory();

    expect(await screen.findByText('Ninguém entrou neste período')).toBeInTheDocument();
    expect(within(main()).queryAllByRole('listitem')).toHaveLength(0);
  });

  it('asks for more days when the period changes, and shows the 7 days first', async () => {
    const user = userEvent.setup();
    const asked: (string | null)[] = [];
    serve((params) => {
      asked.push(params.get('days'));
      return makePlayerHistoryPage();
    });
    await openHistory();
    await screen.findByText('Ninguém entrou neste período');

    await user.click(screen.getByRole('button', { name: '30 dias' }));

    await waitFor(() => {
      expect(asked).toEqual(['7', '30']);
    });
    expect(screen.getByRole('button', { name: '30 dias' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('loads the older visits with "Carregar mais", by the cursor, and announces how many came', async () => {
    const user = userEvent.setup();
    serve((params) =>
      params.get('cursor') === null
        ? makePlayerHistoryPage(
            [makePlayerSession({ name: 'Jogador1', joinedAt: ago(HOUR_MS) })],
            'next',
          )
        : makePlayerHistoryPage([
            makePlayerSession({ name: 'Jogador2', joinedAt: ago(2 * HOUR_MS) }),
          ]),
    );
    await openHistory();
    expect(await findVisits()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));

    await waitFor(() => {
      expect(within(main()).getAllByRole('listitem')).toHaveLength(2);
    });
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('1 visita acrescentada');
  });

  it('says it could not load, with a way to try again', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/players/history', () =>
        HttpResponse.json(makeErrorResponse({ message: 'Falhou.' }), { status: 500 }),
      ),
    );
    await openHistory();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar o histórico',
    );

    serve(() => makePlayerHistoryPage([makePlayerSession({ name: 'Jogador1' })]));
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await findVisits()).toHaveLength(1);
  });

  it('has a way back to the Painel', async () => {
    const user = userEvent.setup();
    await openHistory();

    await user.click(screen.getByRole('link', { name: 'Voltar ao Painel' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Boas-vindas, sobrevivente.' }),
    ).toBeInTheDocument();
  });

  it('has no accessibility violation', async () => {
    serve(() =>
      makePlayerHistoryPage([
        makePlayerSession({ name: 'Jogador1' }),
        makePlayerSession({
          name: 'Jogador2',
          joinedAt: ago(3 * HOUR_MS),
          leftAt: ago(2 * HOUR_MS),
        }),
      ]),
    );
    const { container } = await openHistory();
    await findVisits();

    expect(await axe(container)).toHaveNoViolations();
  });
});
