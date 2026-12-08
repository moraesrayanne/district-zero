import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { MockBackupsRepository } from '../mock/repository';
import { getBackupsRepository } from '../repository';

import { BackupsPage } from './BackupsPage';

function sampleServer(): MockBackupsRepository {
  const repository = getBackupsRepository();
  if (!(repository instanceof MockBackupsRepository)) throw new Error('Expected the sample server');
  return repository;
}

beforeEach(() => {
  sampleServer().reset();
});

describe('BackupsPage', () => {
  it('shows the failure of today above the table', async () => {
    await renderWithProviders(<BackupsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('O backup de hoje falhou');
    expect(screen.getByRole('heading', { level: 1, name: 'Backups' })).toBeInTheDocument();
    expect(screen.getByText(/Disco: 41 de 80 GB/)).toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'Backups' });
    expect(within(table).getAllByRole('row')).toHaveLength(8);
    expect(within(table).getByText('Falhou · disco cheio')).toBeInTheDocument();
    expect(screen.getByText(/Restaurar um backup e criar backups manuais/)).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderWithProviders(<BackupsPage />);
    await screen.findByRole('table', { name: 'Backups' });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows the backup of today as running, without the failure banner', async () => {
    sampleServer().setScenario('running');
    await renderWithProviders(<BackupsPage />);

    expect(await screen.findByText('Em andamento')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when there is no backup yet', async () => {
    sampleServer().setScenario('empty');
    await renderWithProviders(<BackupsPage />);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Nenhum backup ainda' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
