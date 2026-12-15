import type { StartFailure } from '@dz/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { StartFailurePanel } from './StartFailurePanel';

const TIMEOUT: StartFailure = {
  reason: 'timeout',
  attemptStartedAt: '2026-12-08T23:04:00.000Z',
  failedAt: '2026-12-08T23:14:00.000Z',
  timeoutMinutes: 10,
  lines: ['LOG  : Loading world', 'ERROR: <b>not html</b>'],
  truncated: false,
};

// The section has the same title as the block of lines: the block is the `pre`.
function block(): HTMLElement {
  const found = screen
    .getAllByLabelText('Últimas linhas do log')
    .find((el) => el.tagName === 'PRE');
  if (!found) throw new Error('no block of lines');
  return found;
}

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

describe('StartFailurePanel', () => {
  it('says the time limit in minutes, with the times of São Paulo, and shows the lines', () => {
    render(<StartFailurePanel failure={TIMEOUT} />);

    expect(screen.getByText('O servidor não terminou de ligar em 10 minutos')).toBeInTheDocument();
    expect(screen.getByText(/Tentativa das 20:04, falhou às 20:14/)).toBeInTheDocument();
    expect(block()).toHaveTextContent('LOG : Loading world');
  });

  it('shows the text of a line as text, never as HTML', () => {
    render(<StartFailurePanel failure={TIMEOUT} />);

    expect(block()).toHaveTextContent('<b>not html</b>');
    expect(document.querySelector('pre b')).toBeNull();
  });

  it('gives the reason of a game that stopped by itself', () => {
    render(<StartFailurePanel failure={{ ...TIMEOUT, reason: 'exited', timeoutMinutes: null }} />);

    expect(screen.getByText('O jogo encerrou durante a inicialização')).toBeInTheDocument();
  });

  it('gives the reason of a game that restarts in a loop', () => {
    render(
      <StartFailurePanel failure={{ ...TIMEOUT, reason: 'restart_loop', timeoutMinutes: null }} />,
    );

    expect(
      screen.getByText('O jogo reinicia em loop e nunca termina de ligar'),
    ).toBeInTheDocument();
  });

  it('opens the full log in another tab, safely', () => {
    render(<StartFailurePanel failure={TIMEOUT} />);

    const link = screen.getByRole('link', { name: /Ver o log completo/ });
    expect(link).toHaveAttribute('href', '/api/server/start-failure/log');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(link.textContent).toContain('(abre em outra aba)');
  });

  it('copies the lines and says so', async () => {
    const user = userEvent.setup();
    // After the setup of user-event, which installs a clipboard of its own.
    const writeText = vi.fn(() => Promise.resolve());
    stubClipboard(writeText);
    render(<StartFailurePanel failure={TIMEOUT} />);

    await user.click(screen.getByRole('button', { name: 'Copiar linhas' }));

    expect(writeText).toHaveBeenCalledWith('LOG  : Loading world\nERROR: <b>not html</b>');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Linhas copiadas'));
  });

  it('warns that only the last lines are shown when the list was cut', () => {
    render(<StartFailurePanel failure={{ ...TIMEOUT, truncated: true }} />);

    expect(block()).toHaveTextContent('Só as últimas linhas aparecem aqui');
  });

  it('says the log could not be read, and keeps the link, when there are no lines', () => {
    render(<StartFailurePanel failure={{ ...TIMEOUT, lines: [] }} />);

    expect(screen.getByText(/Não foi possível ler o log desta tentativa/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copiar linhas' })).toBeNull();
    expect(screen.getByRole('link', { name: /Ver o log completo/ })).toBeInTheDocument();
  });

  it('keeps the way to the full log when the failure itself could not be read', () => {
    render(<StartFailurePanel failure={undefined} />);

    expect(screen.getByText('Não foi possível ler o motivo desta tentativa')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ver o log completo/ })).toBeInTheDocument();
  });

  it('has the block of lines reachable by keyboard, with a label, and no axe violation', async () => {
    const user = userEvent.setup();
    const { container } = render(<StartFailurePanel failure={TIMEOUT} />);

    await user.tab();
    await user.tab();
    await user.tab();

    expect(block()).toHaveFocus();
    expect(await axe(container)).toHaveNoViolations();
  });
});
