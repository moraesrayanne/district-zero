import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JsonBodyType } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import {
  http,
  HttpResponse,
  makeActivityItem,
  makeActivityPage,
  makeErrorResponse,
  mockServerEvents,
  server,
} from '@/test/msw';
import { renderApp } from '@/test/render-app';

// The event stream only opens with the real server (the sample mode has no stream).
vi.mock('@/features/dashboard/config', () => ({ DASHBOARD_MOCK: false }));

const HOUR_MS = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function serve(pages: (cursor: string | null) => JsonBodyType) {
  server.use(
    http.get('/api/activity', ({ request }) =>
      HttpResponse.json(pages(new URL(request.url).searchParams.get('cursor'))),
    ),
  );
}

async function openActivity() {
  const stream = mockServerEvents();
  const view = await renderApp('/activity');
  await screen.findByRole('heading', { level: 1, name: 'Atividade' }, { timeout: 5000 });
  await stream.waitForConnection();
  return { stream, ...view };
}

// The rows of the timeline only: the menu is a list too.
const main = () => screen.getByRole('main');
const items = () => within(main()).queryAllByRole('listitem');
const findItems = () => within(main()).findAllByRole('listitem');

describe('the Atividade screen', () => {
  it('lists who did what, in the time of Brasília, with the Sistema marked and named', async () => {
    serve(() =>
      makeActivityPage([
        makeActivityItem({
          at: ago(0),
          author: { kind: 'system' },
          action: 'server.stop',
          details: { result: 'succeeded' },
        }),
        makeActivityItem({
          at: ago(HOUR_MS),
          author: { kind: 'user', id: 2, name: 'ana' },
          action: 'server.start',
          details: { result: 'succeeded' },
        }),
      ]),
    );
    await openActivity();

    const [first, second] = await findItems();
    expect(first).toHaveTextContent('Sistema desligou o servidor por inatividade');
    expect(first?.querySelector('[data-slot="author-avatar"]')).toHaveAttribute(
      'data-kind',
      'system',
    );
    expect(second).toHaveTextContent('ana ligou o servidor');
    expect(second?.querySelector('[data-slot="author-avatar"]')).toHaveAttribute(
      'data-kind',
      'user',
    );
    const time = second?.querySelector('time');
    expect(time).toHaveAttribute('dateTime', expect.stringMatching(/^\d{4}-/));
    expect(time).toHaveTextContent(/^\d{2}:\d{2}/);
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent(/^Hoje · /);
  });

  it('writes the time of the day of Brasília, and a day of Brasília is not a day of UTC', async () => {
    serve(() =>
      makeActivityPage([
        makeActivityItem({ at: '2026-12-06T03:30:00.000Z' }),
        makeActivityItem({ at: '2026-12-06T01:30:00.000Z' }),
        makeActivityItem({ at: '2026-12-05T23:00:00.000Z' }),
      ]),
    );
    await openActivity();

    const sections = await within(main()).findAllByRole('region');
    const days = sections.filter((section) => section.querySelector('h2'));
    expect(days.map((day) => day.querySelector('h2')?.textContent)).toEqual([
      expect.stringMatching(/domingo, 06 dez/),
      expect.stringMatching(/sábado, 05 dez/),
    ]);
    expect(within(days[0] as HTMLElement).getAllByRole('listitem')).toHaveLength(1);
    expect(within(days[1] as HTMLElement).getAllByRole('listitem')).toHaveLength(2);
    expect(within(days[0] as HTMLElement).getByText(/^00:30/)).toBeInTheDocument();
    expect(within(days[1] as HTMLElement).getByText(/^22:30/)).toBeInTheDocument();
  });

  it('says "Usuário removido" for an author that no longer exists', async () => {
    serve(() => makeActivityPage([makeActivityItem({ author: { kind: 'unknown', id: 9 } })]));
    await openActivity();

    expect(await screen.findByText('Usuário removido')).toBeInTheDocument();
  });

  it('says a plain sentence for a type it does not know, without breaking the list', async () => {
    serve(() => ({
      items: [
        {
          id: 5,
          at: ago(0),
          author: { kind: 'system' },
          action: 'future.thing',
          details: { secret: 'x' },
        },
        makeActivityItem({ action: 'server.start' }),
      ],
      nextCursor: null,
    }));
    await openActivity();

    const rows = await findItems();
    expect(rows[0]).toHaveTextContent('Sistema fez uma ação');
    expect(rows[1]).toHaveTextContent('ligou o servidor');
  });

  it('shows the texts of the details as text, never as HTML', async () => {
    serve(() =>
      makeActivityPage([
        makeActivityItem({ action: 'mod.install', details: { name: '<b>Evil</b>' } }),
      ]),
    );
    await openActivity();

    const row = (await findItems())[0] as HTMLElement;
    expect(row).toHaveTextContent('instalou o mod <b>Evil</b>');
    expect(row.querySelectorAll('b')).toHaveLength(1);
  });

  it('says the IP is kept for 90 days and shows none', async () => {
    serve(() => makeActivityPage([makeActivityItem()]));
    await openActivity();

    expect(await screen.findByText(/guardado por 90 dias/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
  });

  it('shows the empty state when nothing was recorded', async () => {
    await openActivity();

    expect(await screen.findByText('Nenhuma atividade ainda')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });

  it('says it could not load, and tries again on request', async () => {
    let fail = true;
    serve(() => makeActivityPage([makeActivityItem()]));
    server.use(
      http.get('/api/activity', () =>
        fail
          ? HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 })
          : HttpResponse.json(makeActivityPage([makeActivityItem()])),
      ),
    );
    const user = userEvent.setup();
    await openActivity();

    expect(await screen.findByText('Não foi possível carregar a atividade')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await findItems()).toHaveLength(1);
  });

  describe('Carregar mais', () => {
    const first = [makeActivityItem({ at: ago(0) }), makeActivityItem({ at: ago(1000) })];
    const second = [makeActivityItem({ at: ago(2000) })];
    const pages = (cursor: string | null) =>
      cursor === null ? makeActivityPage(first, 'next') : makeActivityPage(second, null);

    it('brings the older ones, tells how many, and leaves when there are no more', async () => {
      serve(pages);
      const user = userEvent.setup();
      await openActivity();
      expect(await findItems()).toHaveLength(2);

      await user.click(screen.getByRole('button', { name: 'Carregar mais' }));

      await waitFor(() => expect(items()).toHaveLength(3));
      expect(screen.getByRole('status')).toHaveTextContent('1 ação acrescentada');
      expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
      expect(screen.getByRole('status')).toHaveFocus();
    });

    it('works with the keyboard alone', async () => {
      serve(pages);
      const user = userEvent.setup();
      await openActivity();
      await findItems();

      const more = screen.getByRole('button', { name: 'Carregar mais' });
      more.focus();
      await user.keyboard('{Enter}');

      await waitFor(() => expect(items()).toHaveLength(3));
    });

    it('keeps the pages it has when the next one fails, and offers to try again', async () => {
      let fail = true;
      server.use(
        http.get('/api/activity', ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor');
          if (cursor === null) return HttpResponse.json(makeActivityPage(first, 'next'));
          return fail
            ? HttpResponse.json(makeErrorResponse(), { status: 500 })
            : HttpResponse.json(makeActivityPage(second, null));
        }),
      );
      const user = userEvent.setup();
      await openActivity();
      await findItems();

      await user.click(screen.getByRole('button', { name: 'Carregar mais' }));

      expect(await screen.findByText(/Não foi possível carregar mais ações/)).toBeInTheDocument();
      expect(items()).toHaveLength(2);
      fail = false;
      await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
      await waitFor(() => expect(items()).toHaveLength(3));
    });
  });

  it('shows a new action at the top when the activity event arrives, without reloading', async () => {
    const older = makeActivityItem({ at: ago(HOUR_MS), action: 'server.start' });
    let current = [older];
    server.use(http.get('/api/activity', () => HttpResponse.json(makeActivityPage(current))));
    const { stream } = await openActivity();
    expect(await findItems()).toHaveLength(1);
    const row = items()[0];

    const fresh = makeActivityItem({
      at: ago(0),
      action: 'server.stop',
      details: { result: 'succeeded' },
    });
    current = [fresh, older];
    stream.send({ type: 'activity', data: { id: fresh.id } });

    await waitFor(() => expect(items()).toHaveLength(2));
    expect(items()[0]).toHaveTextContent('desligou o servidor');
    // The row that was being read is the same element, not a new one.
    expect(items()[1]).toBe(row);
  });

  it('has no accessibility violation, with items and when empty', async () => {
    serve(() =>
      makeActivityPage(
        [
          makeActivityItem({ author: { kind: 'user', id: 2, name: 'ana' } }),
          makeActivityItem({ author: { kind: 'unknown', id: 9 }, action: 'auth.login' }),
          makeActivityItem({ action: 'server.start_failed' }),
        ],
        'next',
      ),
    );
    const { container } = await openActivity();
    await findItems();

    expect(await axe(container)).toHaveNoViolations();
  });
});
