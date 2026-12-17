import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { FakeEventSource } from '@/test/fake-event-source';
import { makeErrorResponse } from '@/test/msw/factories';
import { server } from '@/test/msw/server';
import { renderWithProviders } from '@/test/render';
import { toast } from '@/shared/ui/primitives/sonner';

import { MAX_LINES } from '../hooks/useServerLog';

import { LogPage } from './LogPage';

type Level = 'info' | 'warn' | 'error';

let counter = 0;
function line(level: Level, text: string, at = '2026-12-10T23:14:01.000Z') {
  counter += 1;
  return JSON.stringify({ id: counter, at, stream: 'stdout', level, text });
}

const source = () => FakeEventSource.latest;
const send = (...lines: string[]) => {
  act(() => {
    for (const data of lines) source().emit('line', data);
  });
};
const open = () => {
  act(() => {
    source().open();
  });
};

async function renderPage() {
  const view = await renderWithProviders(<LogPage />);
  open();
  return view;
}

const list = () => screen.getByRole('region', { name: 'Linhas do log' });

beforeEach(() => {
  counter = 0;
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LogPage', () => {
  it('shows the console as read only, live, with the last lines first', async () => {
    await renderPage();
    send(
      line('info', 'World loaded in 93 s'),
      line('warn', 'Server lag: tick took 188 ms', '2026-12-10T23:14:02.000Z'),
      line('error', 'Mod failed to load', '2026-12-10T23:14:03.000Z'),
    );

    expect(await screen.findByText('World loaded in 93 s')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Log do servidor' })).toBeInTheDocument();
    expect(screen.getByText('Somente leitura · não aceita comandos')).toBeInTheDocument();
    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
    expect(screen.getByText('Log do contêiner do jogo')).toBeInTheDocument();
    const rows = within(list()).getAllByText(/INFO|WARN|ERROR/);
    expect(rows.map((row) => row.textContent)).toEqual(['INFO', 'WARN', 'ERROR']);
    // 23:14 UTC is 20:14 in Brasilia.
    expect(within(list()).getByText('20:14:01')).toBeInTheDocument();
  });

  it('shows a skeleton until the first line, and says when the log is empty', async () => {
    await renderWithProviders(<LogPage />);

    expect(screen.getByRole('status', { name: 'Carregando o log' })).toBeInTheDocument();

    open();

    expect(
      await screen.findByText('O servidor ainda não escreveu nada no log.'),
    ).toBeInTheDocument();
  });

  it('shows the new lines as they arrive', async () => {
    await renderPage();
    send(line('info', 'first'));
    await screen.findByText('first');

    send(line('info', 'second'));

    expect(await screen.findByText('second')).toBeInTheDocument();
  });

  it('filters by level', async () => {
    const user = userEvent.setup();
    await renderPage();
    send(line('info', 'World loaded'), line('warn', 'Server lag'), line('error', 'Mod failed'));
    await screen.findByText('World loaded');

    await user.click(screen.getByRole('button', { name: 'Avisos' }));
    expect(within(list()).queryByText('World loaded')).not.toBeInTheDocument();
    expect(within(list()).getByText('Server lag')).toBeInTheDocument();
    expect(within(list()).getByText('Mod failed')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Erros' }));
    expect(within(list()).queryByText('Server lag')).not.toBeInTheDocument();
    expect(within(list()).getByText('Mod failed')).toBeInTheDocument();
  });

  it('pauses without losing lines, counts the new ones, and shows them on resume', async () => {
    const user = userEvent.setup();
    await renderPage();
    send(line('info', 'before'));
    await screen.findByText('before');

    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    send(line('info', 'while paused 1'), line('info', 'while paused 2'));

    expect(screen.getByText('Pausado · a leitura continua por trás')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: '2 linhas novas desde a pausa · Retomar' }),
    ).toBeInTheDocument();
    expect(within(list()).queryByText('while paused 1')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retomar' }));

    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
    expect(within(list()).getByText('while paused 1')).toBeInTheDocument();
    expect(within(list()).getByText('while paused 2')).toBeInTheDocument();
  });

  it('copies the lines that are on screen, with the filter applied', async () => {
    const user = userEvent.setup();
    await renderPage();
    send(line('info', 'World loaded'), line('error', 'Mod failed'));
    await screen.findByText('Mod failed');

    await user.click(screen.getByRole('button', { name: 'Erros' }));
    await user.click(screen.getByRole('button', { name: 'Copiar' }));

    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe('20:14:01 ERROR Mod failed');
  });

  it('says so when the browser refuses to copy', async () => {
    const user = userEvent.setup();
    await renderPage();
    send(line('info', 'World loaded'));
    await screen.findByText('World loaded');
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    const error = vi.spyOn(toast, 'error').mockImplementation(() => 'id');

    await user.click(screen.getByRole('button', { name: 'Copiar' }));

    expect(error).toHaveBeenCalledWith(expect.stringContaining('Não foi possível copiar o log'));
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeInTheDocument();
  });

  it('warns that the server is off, shows the last run and stops reading', async () => {
    await renderPage();
    send(line('info', 'Last line of the old run'));
    await screen.findByText('Last line of the old run');

    act(() => {
      source().emit('status', JSON.stringify({ serverRunning: false }));
    });

    expect(
      await screen.findByText('Servidor desligado · mostrando a última execução'),
    ).toBeInTheDocument();
    expect(screen.getByText('Last line of the old run')).toBeInTheDocument();
    expect(source().readyState).toBe(2);
  });

  it('keeps the lines while reconnecting and replaces them with the ones of the new connection', async () => {
    await renderPage();
    send(line('info', 'old line'));
    await screen.findByText('old line');

    act(() => {
      source().fail();
    });
    expect(await screen.findByText('Reconectando…')).toBeInTheDocument();
    expect(screen.getByText('old line')).toBeInTheDocument();

    open();
    send(line('info', 'new line'));

    expect(await screen.findByText('new line')).toBeInTheDocument();
    expect(screen.queryByText('old line')).not.toBeInTheDocument();
    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
  });

  it('says there is another log open on a 429 and tries again only when asked', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/server/log', () =>
        HttpResponse.json(makeErrorResponse({ code: 'LOG_STREAMS_LIMIT' }), { status: 429 }),
      ),
    );
    await renderWithProviders(<LogPage />);

    act(() => {
      source().fail({ closed: true });
    });

    expect(
      await screen.findByText('Há outro log aberto; feche-o e tente de novo.'),
    ).toBeInTheDocument();
    expect(FakeEventSource.instances).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('keeps at most 1,000 lines', async () => {
    await renderPage();

    send(...Array.from({ length: MAX_LINES + 100 }, (_, index) => line('info', `line ${index}`)));

    await screen.findByText(`line ${MAX_LINES + 99}`);
    expect(within(list()).queryByText('line 99')).not.toBeInTheDocument();
    expect(within(list()).getByText('line 100')).toBeInTheDocument();
    expect(within(list()).getAllByText('INFO')).toHaveLength(MAX_LINES);
  });

  it('closes the stream when the screen leaves', async () => {
    const { unmount } = await renderPage();
    const current = source();

    unmount();

    expect(current.readyState).toBe(2);
  });
});

describe('LogPage and the screen reader', () => {
  it('is not a live region, and only the state of the reading is announced', async () => {
    await renderPage();
    send(line('info', 'a line'));
    await screen.findByText('a line');

    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    expect(list()).toHaveAttribute('aria-live', 'off');
    expect(list()).toHaveAttribute('tabindex', '0');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Ao vivo');
    expect(list()).not.toContainElement(status);
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage();
    send(line('info', 'a line'), line('warn', 'a warning'), line('error', 'an error'));
    await screen.findByText('an error');

    expect(await axe(container)).toHaveNoViolations();
  });
});
