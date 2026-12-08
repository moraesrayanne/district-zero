import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { MockActivityRepository } from '../mock/repository';
import { getActivityRepository } from '../repository';

import { ActivityPage } from './ActivityPage';

function sampleServer(): MockActivityRepository {
  const repository = getActivityRepository();
  if (!(repository instanceof MockActivityRepository))
    throw new Error('Expected the sample server');
  return repository;
}

async function renderPage() {
  const view = await renderWithProviders(<ActivityPage />);
  await screen.findByRole('heading', { level: 2, name: 'Hoje · sexta, 05 dez' });
  return view;
}

beforeEach(() => {
  sampleServer().reset();
});

describe('ActivityPage', () => {
  it('lists the days, the authors and the before and after of the world options', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Atividade' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Ontem · quinta, 04 dez' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(9);
    expect(screen.getAllByRole('img', { name: 'Sistema' }).length).toBeGreaterThan(0);

    const water = screen.getByText('Corte de água').closest('li');
    expect(water).toHaveTextContent('antes: 0 a 30 dias');
    expect(water).toHaveTextContent('depois: 0 a 2 meses');
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('filters by author and by kind, and says when nothing is left', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(
      within(screen.getByRole('group', { name: 'Autor' })).getByRole('button', { name: 'Jack' }),
    );
    await user.click(
      within(screen.getByRole('group', { name: 'Tipo' })).getByRole('button', { name: 'Mods' }),
    );

    await waitFor(() => {
      expect(screen.queryByText(/ligou o servidor/)).not.toBeInTheDocument();
    });
    expect(screen.getByText(/instalou '69 Ford Mustang/)).toBeInTheDocument();

    // The system never installs a mod.
    await user.click(
      within(screen.getByRole('group', { name: 'Autor' })).getByRole('button', { name: 'Sistema' }),
    );

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Nada com esses filtros' }),
    ).toBeInTheDocument();
  });

  it('says so when nobody did anything yet', async () => {
    sampleServer().setEmpty(true);
    await renderWithProviders(<ActivityPage />);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Nenhuma atividade ainda' }),
    ).toBeInTheDocument();
  });
});
