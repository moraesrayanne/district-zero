import type { Alert } from '@dz/shared';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { handleServerEvent } from '@/app/server-events';
import { axe } from '@/test/axe';
import { setViewportWidth } from '@/test/match-media';
import {
  alertsState,
  authState,
  changesState,
  http,
  HttpResponse,
  makePendingChange,
  server,
} from '@/test/msw';
import { createTestQueryClient, renderWithProviders } from '@/test/render';

import { AlertsList } from './AlertsList';

const FAILED: Alert = {
  kind: 'backup.failed',
  id: 'run:2026-01-09T06:00:00.000Z',
  data: {
    at: '2026-01-09T06:00:00.000Z',
    reason: 'restic_failed',
    lastSuccessAt: '2026-01-08T06:05:00.000Z',
  },
};
const RUNNING: Alert = {
  kind: 'backup.running',
  id: 'backup.running',
  data: { since: '2026-12-09T06:00:00.000Z' },
};
const GAME_UPDATE: Alert = {
  kind: 'game.update_available',
  id: 'game.update_available',
  data: { branch: 'example-branch', installedBuildId: '1000001', latestBuildId: '1000002' },
};
const PENDING: Alert = {
  kind: 'changes.pending',
  id: 'changes.pending',
  data: { count: 1, authors: [{ kind: 'system' }] },
};
const UNAPPLIED: Alert = {
  kind: 'changes.unapplied',
  id: 'changes.unapplied',
  data: { count: 1 },
};

function onePending() {
  changesState.set([
    makePendingChange({
      id: 1,
      author: { kind: 'user', id: 1, name: 'ana' },
      intent: {
        type: 'mod.install',
        workshopId: '1000000001',
        title: 'Mod de exemplo',
        modIds: ['Sample'],
        maps: [],
        requires: [],
      },
    }),
  ]);
}

async function open(alerts: Alert[], onRestartToApply = () => undefined) {
  alertsState.set(alerts);
  const queryClient = createTestQueryClient();
  const view = await renderWithProviders(
    <>
      <h1 tabIndex={-1}>Painel</h1>
      <AlertsList onRestartToApply={onRestartToApply} />
    </>,
    { queryClient },
  );
  // The first read ends before the test pushes an event, or it would overwrite the event.
  await waitFor(() => {
    expect(queryClient.getQueryState(['alerts'])?.status).toBe('success');
  });
  return { ...view, queryClient };
}

const send = (queryClient: ReturnType<typeof createTestQueryClient>, alerts: Alert[]) =>
  act(() => {
    handleServerEvent({ type: 'alerts', data: { alerts } }, queryClient);
  });

// Holds the answer of the mark until the test lets it go: a timer would let the answer arrive
// before a slow machine got to look at the "Marcando…" state.
function holdAckAnswers() {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post('/api/alerts/:id/ack', async ({ params }) => {
      await gate;
      const id = decodeURIComponent(String(params.id));
      alertsState.acks().push(id);
      alertsState.set(alertsState.alerts().filter((alert) => alert.id !== id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return release;
}

// Marks the failure as seen and waits until the button shows "Marcando…", so the test pushes the
// event only after the click was handled; the held answer keeps the request pending until then.
async function markFailureAsSeen(user: ReturnType<typeof userEvent.setup>) {
  holdAckAnswers();
  await user.click(await screen.findByRole('button', { name: 'Marcar como visto' }));
  return screen.findByRole('button', { name: 'Marcando…' });
}

describe('the failure of the backup', () => {
  it('shows the Operador the failure and the details, and no mark of seen', async () => {
    authState.set({ state: 'active', user: { id: 7, username: 'irmao', role: 'operator' } });
    await open([FAILED]);

    expect(await screen.findByRole('alert')).toHaveTextContent('O backup falhou');
    expect(screen.getByRole('button', { name: 'Ver detalhes' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Marcar como visto' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the date, the reason and the last good backup, with the two actions', async () => {
    await open([FAILED]);

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('O backup falhou');
    expect(banner).toHaveTextContent(
      '09/01/2026 03:00 · o envio ao restic falhou. O último backup válido é de 08/01/2026 03:05.',
    );
    expect(screen.getByRole('button', { name: 'Ver detalhes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar como visto' })).toBeInTheDocument();
  });

  it('says so when there is no valid backup yet, and when the date is not known', async () => {
    await open([
      {
        kind: 'backup.failed',
        id: 'no_result',
        data: { at: null, reason: 'no_result', lastSuccessAt: null },
      },
    ]);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'ainda não há resultado de backup. Ainda não há backup válido registrado.',
    );
  });

  it('opens and closes the details with the keyboard, saying what to do', async () => {
    const user = userEvent.setup();
    await open([FAILED]);
    const button = await screen.findByRole('button', { name: 'Ver detalhes' });
    const detail = /credenciais do restic/;

    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(detail)).not.toBeVisible();

    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(detail)).toBeVisible();
    expect(button).toHaveAttribute('aria-controls', screen.getByText(detail).parentElement?.id);

    await user.keyboard(' ');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(detail)).not.toBeVisible();
  });

  it('marks it as seen: loading, then it goes away with the event, and the mark is sent', async () => {
    const user = userEvent.setup();
    const release = holdAckAnswers();
    const { queryClient } = await open([FAILED]);

    await user.click(await screen.findByRole('button', { name: 'Marcar como visto' }));

    expect(await screen.findByRole('button', { name: 'Marcando…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    send(queryClient, []);
    release();
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(alertsState.acks()).toEqual([FAILED.id]);
    });
  });

  it('says "de hoje" when the failure is from today', async () => {
    const at = new Date().toISOString();
    await open([{ ...FAILED, data: { ...FAILED.data, at } }]);

    expect(await screen.findByRole('alert')).toHaveTextContent('O backup de hoje falhou');
  });

  it('shows the error of the API in the banner and lets the person try again', async () => {
    const user = userEvent.setup();
    alertsState.failAcks(500, 'INTERNAL_ERROR');
    await open([FAILED]);

    await user.click(await screen.findByRole('button', { name: 'Marcar como visto' }));

    expect(
      await screen.findByText('Algo deu errado do nosso lado. Tente de novo em instantes.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar como visto' })).toBeEnabled();
  });

  it('only shows a phone the sentence, with no action', async () => {
    setViewportWidth(375);
    await open([FAILED]);

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Último backup válido: 08/01/2026 03:05.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('the other alerts', () => {
  it('says the backup is running and that the actions wait for it', async () => {
    await open([RUNNING]);

    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent('Backup em andamento');
    expect(banner).toHaveTextContent(
      'Ligar, desligar, reiniciar e gravar mudanças ficam bloqueados até o fim do backup. Começou às 03:00.',
    );
  });

  it('says there is a new version of the game, with the branch and no action', async () => {
    await open([GAME_UPDATE]);

    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent('Nova versão do jogo');
    expect(banner).toHaveTextContent(
      'Há uma versão mais nova do jogo no branch "example-branch". Ela é baixada sozinha no próximo Ligar.',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the pending changes and the unapplied ones, with the restart wired to the action', async () => {
    onePending();
    const user = userEvent.setup();
    const onRestart = vi.fn();
    await open([UNAPPLIED, PENDING], onRestart);

    expect(await screen.findByText('Pendências não aplicadas')).toBeInTheDocument();
    expect(await screen.findByText('Alterações pendentes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reiniciar para aplicar' }));
    expect(onRestart).toHaveBeenCalledOnce();
  });

  it('keeps the order of the API', async () => {
    onePending();
    await open([FAILED, UNAPPLIED, PENDING, RUNNING, GAME_UPDATE]);

    await screen.findByText('Nova versão do jogo');
    const titles = Array.from(
      document.querySelectorAll('[data-slot="banner"] p.font-semibold'),
    ).map((title) => title.textContent);
    expect(titles).toEqual([
      'O backup falhou',
      'Pendências não aplicadas',
      'Alterações pendentes',
      'Backup em andamento',
      'Nova versão do jogo',
    ]);
  });

  it('takes no room and says nothing when there is no alert', async () => {
    const { container } = await open([]);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(container.querySelector('[data-alert-slot]')).toBeNull();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    onePending();
    const { container } = await open([FAILED, UNAPPLIED, RUNNING, GAME_UPDATE]);
    await screen.findByText('Backup em andamento');
    await screen.findByText('Nova versão do jogo');
    await screen.findByText('Pendências não aplicadas');

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the list following the event alerts', () => {
  it('shows an alert that arrives and removes the one that went away, with no reload', async () => {
    const { queryClient } = await open([]);

    send(queryClient, [RUNNING]);
    expect(await screen.findByRole('status')).toHaveTextContent('Backup em andamento');

    send(queryClient, [FAILED]);
    expect(await screen.findByRole('alert')).toHaveTextContent('O backup falhou');
    expect(screen.queryByText('Backup em andamento')).not.toBeInTheDocument();

    send(queryClient, []);
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('keeps the same banner, with its role, when the list changes around it', async () => {
    const { queryClient } = await open([FAILED]);
    const before = await screen.findByRole('alert');

    send(queryClient, [FAILED, RUNNING]);
    await screen.findByText('Backup em andamento');

    expect(screen.getByRole('alert')).toBe(before);
    expect(before).toHaveAttribute('role', 'alert');
  });
});

describe('the focus when an alert goes away', () => {
  it('goes to the next alert that has an action', async () => {
    onePending();
    const user = userEvent.setup();
    const { queryClient } = await open([FAILED, PENDING]);
    await screen.findByRole('button', { name: /Descartar: / });
    const pending = await markFailureAsSeen(user);
    expect(pending).toHaveFocus();
    send(queryClient, [PENDING]);

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /Descartar: / }));
    });
  });

  it('goes to the title of the page when no alert is left', async () => {
    const user = userEvent.setup();
    const { queryClient } = await open([FAILED]);
    const pending = await markFailureAsSeen(user);
    expect(pending).toHaveFocus();
    send(queryClient, []);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Painel' })).toHaveFocus();
    });
  });
});
