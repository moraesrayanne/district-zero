import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { MockLogRepository } from '../mock/repository';
import { getLogRepository } from '../repository';

import { LogPage } from './LogPage';

function sampleServer(): MockLogRepository {
  const repository = getLogRepository();
  if (!(repository instanceof MockLogRepository)) throw new Error('Expected the sample server');
  return repository;
}

async function renderPage() {
  const view = await renderWithProviders(<LogPage />);
  await screen.findByText('Starting Project Zomboid server 42.13.1');
  return view;
}

beforeEach(() => {
  sampleServer().reset();
});

describe('LogPage', () => {
  it('shows the console as read only, live', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Log do servidor' })).toBeInTheDocument();
    expect(screen.getByText('Somente leitura · não aceita comandos')).toBeInTheDocument();
    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
    expect(screen.getByText('server-console.txt')).toBeInTheDocument();
    expect(screen.getByRole('log', { name: 'Linhas do log' })).toHaveTextContent(
      'World loaded in 93 s',
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters by level', async () => {
    const user = userEvent.setup();
    await renderPage();
    const log = screen.getByRole('log', { name: 'Linhas do log' });

    await user.click(screen.getByRole('button', { name: 'Avisos' }));
    expect(within(log).queryByText('World loaded in 93 s')).not.toBeInTheDocument();
    expect(within(log).getByText(/Server lag: tick took 188 ms/)).toBeInTheDocument();
    expect(within(log).getByText(/failed to load/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Erros' }));
    expect(within(log).queryByText(/Server lag/)).not.toBeInTheDocument();
    expect(within(log).getByText(/failed to load/)).toBeInTheDocument();
  });

  it('pauses and resumes', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Pausar' }));

    expect(screen.getByText('Pausado · a leitura continua por trás')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /linhas novas desde a pausa · Retomar/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retomar' }));

    expect(screen.getByText('Ao vivo')).toBeInTheDocument();
  });

  it('copies the lines that are on screen', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Erros' }));
    await user.click(screen.getByRole('button', { name: 'Copiar' }));

    expect(await screen.findByRole('button', { name: 'Copiado' })).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(
      '20:14:05 ERROR Mod ImprovisedSilencers failed to load: missing file media/lua/shared/IS_Main.lua',
    );
  });
});
