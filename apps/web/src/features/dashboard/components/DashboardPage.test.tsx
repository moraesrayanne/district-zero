import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ShellFooterContext } from '@/app/layout/shell-footer-context';
import { axe } from '@/test/axe';
import { installMatchMedia, setViewportWidth } from '@/test/match-media';
import { renderWithProviders } from '@/test/render';
import { PANEL_READY_MARK } from '@/shared/utils/performance';

import { createSampleSnapshot, samplePending, samplePlayers, sampleTime } from '../mock/data';
import { createMockRepository, type MockDashboardRepository } from '../mock/repository';
import { DashboardRepositoryContext } from '../repository';
import type { DashboardSnapshot } from '../types';

import { DashboardPage } from './DashboardPage';

const OFF: Partial<DashboardSnapshot> = {
  status: 'off',
  startedAt: null,
  players: [],
  autoShutdown: { enabled: true, minutes: 30, remainingMin: null, countdownStartedAt: null },
};

let repository: MockDashboardRepository;

// The footer of the phone lives in the shell: a stand-in element receives it here.
function PhoneFooter({ children }: { children: ReactNode }) {
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  return (
    <ShellFooterContext.Provider value={footer}>
      {children}
      <div ref={setFooter} data-testid="footer" />
    </ShellFooterContext.Provider>
  );
}

async function renderPage(snapshot: Partial<DashboardSnapshot> = {}, { phone = false } = {}) {
  if (phone) installMatchMedia(390);
  repository = createMockRepository(createSampleSnapshot(snapshot));
  const page = (
    <DashboardRepositoryContext.Provider value={repository}>
      <DashboardPage />
    </DashboardRepositoryContext.Provider>
  );
  const view = await renderWithProviders(phone ? <PhoneFooter>{page}</PhoneFooter> : page);
  await screen.findByText('Servidor');
  return view;
}

// Fake timers run the sample server's start and stop sequences without waiting for them.
function user() {
  return userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
}

function badge() {
  const element = document.querySelector('[data-slot="status-badge"]');
  if (!element) throw new Error('no status badge on screen');
  return element;
}

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  repository.dispose();
  vi.useRealTimers();
});

describe('Painel on a computer', () => {
  it('shows the server that is on, with the players and the pending change', async () => {
    await renderPage();

    expect(badge()).toHaveTextContent('Ligado');
    expect(screen.getByRole('heading', { name: 'Jogadores online' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /1 mudança pendente/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ligar' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Desligar' })).not.toHaveAttribute('aria-disabled');
  });

  it('starts the server step by step and says so when it is on', async () => {
    await renderPage(OFF);
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Ligar' }));
    await pass(200);

    expect(badge()).toHaveTextContent('Ligando');
    const steps = screen.getByRole('list', { name: /etapas/i });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Aguarde terminar de ligar.')).toBeVisible();

    await pass(1600);
    expect(badge()).toHaveTextContent('Atualizando');

    await pass(2200 + 2600);
    expect(badge()).toHaveTextContent('Ligado');
    expect(await screen.findByText('Servidor ligado')).toBeVisible();
    expect(screen.getByText('1 mudança aplicada.')).toBeVisible();
  });

  it('stops at once when nobody is online', async () => {
    await renderPage({ players: [], pending: [] });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Desligar' }));
    await pass(200);

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(badge()).toHaveTextContent('Desligando');

    await pass(2200);
    expect(badge()).toHaveTextContent('Desligado');
    expect(await screen.findByText('O mundo foi salvo.')).toBeVisible();
  });

  it('asks before stopping with players online, and lists who is playing', async () => {
    await renderPage();
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Desligar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Desligar com 2 jogadores online?' });
    const list = within(dialog).getByRole('list', { name: 'Jogadores online' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveTextContent('Ray');
    expect(list).toHaveTextContent('jogando há 1 h 02');
    expect(list).toHaveTextContent('Jack');
    expect(list).toHaveTextContent('jogando há 41 min');
    expect(within(dialog).getByText(/O jogo salva o mundo antes de desligar/)).toBeVisible();
  });

  it('keeps the server on when the confirmation is cancelled', async () => {
    await renderPage();
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Desligar' }));
    await actions.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await pass(3000);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(badge()).toHaveTextContent('Ligado');
  });

  it('stops after "Desligar mesmo assim" and returns to off', async () => {
    await renderPage();
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Desligar' }));
    await actions.click(await screen.findByRole('button', { name: 'Desligar mesmo assim' }));
    await pass(200);
    await waitFor(() => {
      expect(badge()).toHaveTextContent('Desligando');
    });

    await pass(2200);
    expect(badge()).toHaveTextContent('Desligado');
  });

  it('names the other administrator in the restart confirmation', async () => {
    await renderPage({ pending: samplePending('both') });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Reiniciar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
    expect(dialog).toHaveTextContent('As mudanças de Jack serão aplicadas junto.');
    expect(dialog).toHaveTextContent('não é sua');
    expect(within(dialog).getByRole('button', { name: 'Reiniciar e aplicar' })).toBeVisible();
  });

  it('restarts through stopping into a new start, with no stop in "Desligado"', async () => {
    await renderPage({ players: [], pending: samplePending('ray') });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Reiniciar' }));
    await actions.click(await screen.findByRole('button', { name: 'Reiniciar e aplicar' }));
    await pass(200);
    await waitFor(() => {
      expect(badge()).toHaveTextContent('Desligando');
    });

    await pass(2200);
    expect(badge()).toHaveTextContent('Ligando');

    await pass(1600 + 2200 + 2600);
    expect(badge()).toHaveTextContent('Ligado');
  });

  it('discards a pending change with a message', async () => {
    await renderPage();
    const actions = user();

    await actions.click(screen.getByRole('button', { name: /1 mudança pendente/ }));
    await actions.click(screen.getByRole('button', { name: /Descartar a mudança de Ray/ }));
    await pass(200);

    expect(await screen.findByText('Mudança de Ray descartada')).toBeVisible();
    expect(screen.queryByRole('button', { name: /mudança pendente/ })).not.toBeInTheDocument();
  });

  it('shows the last log lines of a failed start and offers to start again', async () => {
    await renderPage({
      status: 'failed',
      startedAt: null,
      players: [],
      failure: { at: sampleTime(20, 30), step: 'loadWorld' },
      recentLog: ['linha 1', 'linha 2', 'linha 3', 'linha 4'],
    });

    expect(badge()).toHaveTextContent('Falhou ao ligar');
    expect(screen.getByText(/linha 1\s+linha 2\s+linha 3\s+linha 4/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ligar' })).not.toHaveAttribute('aria-disabled');
  });

  it('says the server does not answer, and still lets it be restarted', async () => {
    await renderPage({
      status: 'problem',
      unresponsiveSince: sampleTime(20, 33),
      recentLog: ['sem resposta'],
    });

    expect(badge()).toHaveTextContent('Com problema');
    expect(screen.getByRole('button', { name: 'Reiniciar' })).not.toHaveAttribute('aria-disabled');
  });

  it('blocks every power button, with the reason, when there is no contact', async () => {
    await renderPage({ status: 'offline', resumeStatus: 'on', lastResponseAt: sampleTime(20, 31) });

    expect(screen.getAllByText('Sem comunicação com o servidor').length).toBeGreaterThan(0);
    for (const name of ['Ligar', 'Reiniciar', 'Desligar']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
    }
    expect(screen.getByRole('button', { name: 'Tentar agora' })).toBeVisible();
  });

  it('blocks the power buttons while a backup runs', async () => {
    await renderPage({ backup: { running: true, failure: null } });

    expect(screen.getByText('Backup em andamento, tente de novo em instantes.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Desligar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('warns that the server was started outside the panel with changes waiting', async () => {
    await renderPage({ externalStart: true });

    expect(screen.getByText('Há mudanças pendentes não aplicadas')).toBeVisible();
    expect(screen.getByText(/ligado por fora do painel/)).toBeVisible();
  });

  it('explains a failed backup', async () => {
    await renderPage({
      backup: {
        running: false,
        failure: {
          at: sampleTime(3, 0),
          reason: 'Disco cheio',
          detail: 'faltaram 2,1 GB para concluir',
          lastValidAt: sampleTime(3, 0, 4),
        },
      },
    });

    expect(screen.getByRole('alert')).toHaveTextContent('O backup de hoje falhou');
  });

  it('changes the automatic shutdown through the repository', async () => {
    await renderPage();
    const actions = user();

    await actions.click(screen.getByRole('switch', { name: 'Desligamento automático' }));
    await pass(200);

    await waitFor(() => {
      expect(screen.getByRole('switch', { name: 'Desligamento automático' })).not.toBeChecked();
    });
  });

  it('switches the history chart with the metric card', async () => {
    await renderPage();
    const actions = user();

    await actions.click(screen.getByRole('button', { name: /Memória/ }));

    expect(await screen.findByRole('img', { name: /Histórico de Memória/ })).toBeInTheDocument();
  });

  it('shows the skeleton until the state arrives', async () => {
    const mark = vi.spyOn(performance, 'mark');
    repository = createMockRepository(createSampleSnapshot());
    repository.hold();
    await renderWithProviders(
      <DashboardRepositoryContext.Provider value={repository}>
        <DashboardPage />
      </DashboardRepositoryContext.Provider>,
    );

    expect(document.querySelector('[data-slot="status-badge"]')).not.toBeInTheDocument();
    expect(screen.queryByText('Servidor')).not.toBeInTheDocument();
    expect(mark.mock.calls.filter(([name]) => name === PANEL_READY_MARK)).toHaveLength(0);
    mark.mockRestore();
  });

  it('marks dz:panel-ready when the state of the server shows, once', async () => {
    // The fake timers replace the clock of the page, so the call is what is checked.
    const mark = vi.spyOn(performance, 'mark');
    await renderPage();

    expect(mark.mock.calls.filter(([name]) => name === PANEL_READY_MARK)).toHaveLength(1);
    mark.mockRestore();
  });

  it('has no accessibility violations with the server on and while it starts', async () => {
    const { container } = await renderPage();
    expect(await axe(container)).toHaveNoViolations();

    repository.load(createSampleSnapshot({ ...OFF, status: 'starting', step: 'loadWorld' }));
    await pass(200);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Painel on a phone', () => {
  it('has one power button in the footer when the server is off, and no group of three', async () => {
    await renderPage({ ...OFF, pending: [] }, { phone: true });

    const footer = screen.getByTestId('footer');
    expect(within(footer).getByRole('button', { name: 'Ligar servidor' })).toBeVisible();
    expect(within(footer).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Reiniciar' })).not.toBeInTheDocument();
  });

  it('has Reiniciar and Desligar servidor in the footer when the server is on', async () => {
    await renderPage({}, { phone: true });

    const footer = screen.getByTestId('footer');
    expect(within(footer).getAllByRole('button')).toHaveLength(2);
    expect(within(footer).getByRole('button', { name: 'Reiniciar' })).toBeVisible();
    expect(within(footer).getByRole('button', { name: 'Desligar servidor' })).toBeVisible();
  });

  it('confirms in a sheet before it restarts, even with nobody online and nothing pending', async () => {
    await renderPage({ players: [], pending: [] }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Reiniciar' }));

    const sheet = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
    expect(sheet).toHaveTextContent('O servidor fica fora do ar por alguns minutos.');
    expect(badge()).toHaveTextContent('Ligado');
  });

  it('warns the players will be disconnected, then restarts through Desligando into Ligando', async () => {
    await renderPage({ players: samplePlayers(2), pending: [] }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Reiniciar' }));
    const sheet = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
    expect(sheet).toHaveTextContent('Os jogadores online serão desconectados por alguns minutos.');
    expect(sheet).toHaveTextContent('Ray');
    expect(sheet).toHaveTextContent('Jack');

    await actions.click(within(sheet).getByRole('button', { name: 'Reiniciar' }));
    await pass(200);
    await waitFor(() => {
      expect(badge()).toHaveTextContent('Desligando');
    });
    expect(screen.getByRole('button', { name: 'Desligando…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await pass(2200);
    expect(badge()).toHaveTextContent('Ligando');
  });

  it('closes the restart sheet with Cancelar without restarting', async () => {
    await renderPage({ players: samplePlayers(1) }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Reiniciar' }));
    const sheet = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
    expect(within(sheet).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    await actions.click(within(sheet).getByRole('button', { name: 'Cancelar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(badge()).toHaveTextContent('Ligado');
  });

  it('has no accessibility violations with the restart sheet open', async () => {
    await renderPage({ players: samplePlayers(2) }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Reiniciar' }));
    const sheet = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });

    expect(await axe(sheet)).toHaveNoViolations();
  });

  it('confirms in a sheet before it starts, then walks the steps', async () => {
    await renderPage({ ...OFF, pending: [] }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Ligar servidor' }));
    const sheet = await screen.findByRole('dialog', { name: 'Ligar o servidor?' });
    expect(sheet).toHaveTextContent('Costuma levar de 2 a 4 minutos');

    await actions.click(within(sheet).getByRole('button', { name: 'Ligar' }));
    await pass(200);

    await waitFor(() => {
      expect(badge()).toHaveTextContent('Ligando');
    });
    expect(screen.getByRole('button', { name: 'Ligando…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await pass(1600 + 2200 + 2600);
    expect(badge()).toHaveTextContent('Ligado');
    expect(screen.getByRole('button', { name: 'Desligar servidor' })).toBeVisible();
  });

  it('lists what the start will apply', async () => {
    await renderPage({ ...OFF, pending: samplePending('ray') }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Ligar servidor' }));

    const sheet = await screen.findByRole('dialog', { name: 'Ligar o servidor?' });
    expect(sheet).toHaveTextContent('Ray alterou 3 opções do mundo');
  });

  it('asks before stopping with players online, listing them', async () => {
    await renderPage({ players: samplePlayers(2) }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Desligar servidor' }));

    const sheet = await screen.findByRole('dialog', { name: 'Desligar com 2 jogadores online?' });
    expect(sheet).toHaveTextContent('Ray');
    expect(sheet).toHaveTextContent('Jack');
  });

  it('only reads the pending changes: no discard, a pointer to the computer', async () => {
    await renderPage({}, { phone: true });

    expect(screen.getByText('Para revisar ou descartar, use o computador.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Descartar/ })).not.toBeInTheDocument();
  });

  it('shows the automatic shutdown as one line, without settings', async () => {
    await renderPage({}, { phone: true });

    expect(screen.getByText('Desligamento automático pausado: 2 jogadores online')).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage({}, { phone: true });

    expect(await axe(container)).toHaveNoViolations();
  });

  const PHONE_STATES: [string, Partial<DashboardSnapshot>, string, string][] = [
    ['off', { ...OFF, pending: [] }, 'Desligado', 'Ligar servidor'],
    [
      'updating',
      { ...OFF, status: 'updating', step: 'update' },
      'Atualizando jogo e mods',
      'Ligando…',
    ],
    ['starting', { ...OFF, status: 'starting', step: 'loadWorld' }, 'Ligando', 'Ligando…'],
    ['stopping', { status: 'stopping', players: [] }, 'Desligando', 'Desligando…'],
    ['failed', { ...OFF, status: 'failed' }, 'Falhou ao ligar', 'Ligar servidor'],
  ];

  it.each(PHONE_STATES)(
    'shows the state %s with its badge and its one button, and no Reiniciar',
    async (_name, snapshot, label, button) => {
      await renderPage(snapshot, { phone: true });

      expect(badge()).toHaveTextContent(label);
      const footer = screen.getByTestId('footer');
      expect(within(footer).getAllByRole('button')).toHaveLength(1);
      expect(within(footer).getByRole('button', { name: button })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Reiniciar/ })).not.toBeInTheDocument();
    },
  );

  it('shows the state on with its badge and the two buttons', async () => {
    await renderPage({}, { phone: true });

    expect(badge()).toHaveTextContent('Ligado');
    const footer = screen.getByTestId('footer');
    expect(within(footer).getAllByRole('button')).toHaveLength(2);
  });

  it('sends the person to the computer for the log when the start failed', async () => {
    await renderPage({ ...OFF, status: 'failed' }, { phone: true });

    expect(screen.getByText(/Veja o log no computador/)).toBeInTheDocument();
  });

  it('shows the last lines of the failed start, only to read, with a pointer to the computer', async () => {
    await renderPage(
      { ...OFF, status: 'failed', recentLog: ['linha 1', 'linha 2'] },
      { phone: true },
    );

    expect(screen.getByText(/linha 1\s+linha 2/)).toBeVisible();
    expect(screen.getByText('Para desfazer as mudanças, use o computador.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Desfazer/ })).not.toBeInTheDocument();
  });

  it('focuses Cancelar in the sheet of the players and closes it with Esc', async () => {
    await renderPage({ players: samplePlayers(2) }, { phone: true });
    const actions = user();

    await actions.click(screen.getByRole('button', { name: 'Desligar servidor' }));
    const sheet = await screen.findByRole('dialog', { name: 'Desligar com 2 jogadores online?' });
    expect(within(sheet).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    await actions.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('swaps to the layout of the computer at 768 px without mounting the page again', async () => {
    await renderPage({}, { phone: true });
    const title = screen.getByRole('heading', { level: 1 });
    expect(screen.getByTestId('footer')).toContainElement(
      screen.getByRole('button', { name: 'Desligar servidor' }),
    );

    act(() => {
      setViewportWidth(844);
    });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Reiniciar' })).toBeVisible());
    expect(screen.getByTestId('footer')).toBeEmptyDOMElement();
    expect(title.isConnected).toBe(true);
  });

  it('has no accessibility violations with the server off either', async () => {
    const { container } = await renderPage({ ...OFF, pending: [] }, { phone: true });

    expect(await axe(container)).toHaveNoViolations();
  });
});
