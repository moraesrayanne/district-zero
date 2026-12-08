import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { MockWorldRepository } from '../mock/repository';
import { getWorldRepository } from '../repository';

import { WorldPage } from './WorldPage';

function sampleServer(): MockWorldRepository {
  const repository = getWorldRepository();
  if (!(repository instanceof MockWorldRepository)) throw new Error('Expected the sample server');
  return repository;
}

async function renderPage() {
  const view = await renderWithProviders(<WorldPage />);
  await screen.findByText('Tudo salvo.', { exact: false });
  return view;
}

async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  field: string,
  option: string,
) {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: new RegExp(option) }));
}

beforeEach(() => {
  sampleServer().reset();
});

describe('WorldPage', () => {
  it('shows the 15 categories and the 330 options of the game', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Mundo' })).toBeInTheDocument();
    expect(screen.getByText(/330 opções em 15 categorias/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Categorias' })).getAllByRole('button'),
    ).toHaveLength(15);
    expect(
      screen.getByRole('heading', { level: 2, name: 'População de zumbis' }),
    ).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('counts the unsaved changes and discards them', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));

    expect(screen.getByText('1 alteração não salva')).toBeInTheDocument();
    expect(screen.getByText('Alterado agora')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(screen.queryByText('1 alteração não salva')).not.toBeInTheDocument();
  });

  it('moves the multiplier along with the population and restores the default', async () => {
    const user = userEvent.setup();
    await renderPage();

    await chooseOption(user, 'População de zumbis', 'Alta');

    expect(screen.getByRole('textbox', { name: 'Multiplicador de população' })).toHaveValue('2,00');
    expect(screen.getByText('2 alterações não salvas')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Restaurar padrão de População de zumbis' }),
    );

    expect(screen.queryByText(/^\d+ alterações? não salvas?$/)).not.toBeInTheDocument();
  });

  it('blocks the review while a number has an error', async () => {
    const user = userEvent.setup();
    await renderPage();

    const field = screen.getByRole('textbox', { name: 'Limite de zumbis antes de apagar' });
    await user.clear(field);
    await user.type(field, '6000');

    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Use um valor entre 0 e 5.000.').length).toBeGreaterThan(0);
    expect(screen.getByText('Corrija os campos com erro para salvar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revisar e salvar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('reviews, saves and shows the saved value as the new starting point', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('switch', { name: 'Gerador do lado de fora' }));
    await user.click(screen.getByRole('button', { name: 'Revisar e salvar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Revisar 1 alteração' });
    expect(within(dialog).getByText('Gerador do lado de fora')).toBeInTheDocument();
    expect(within(dialog).getByText('Sim')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Salvar 1 alteração' }));

    expect(await screen.findByText('1 opção salva')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.queryByText('1 alteração não salva')).not.toBeInTheDocument();
  });

  it('filters by text, by "só alteradas" and says when nothing is left', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.type(screen.getByRole('searchbox', { name: 'Buscar opções' }), 'helicóptero');
    expect(screen.getByText('Frequência do helicóptero')).toBeInTheDocument();
    expect(screen.queryByText('Casas trancadas')).not.toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Buscar opções' }));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar opções' }), 'radiação nuclear');
    expect(
      await screen.findByText('Nenhuma opção encontrada para "radiação nuclear"'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await user.click(screen.getByRole('button', { name: /Só alteradas do padrão/ }));

    expect(screen.getByText('Frequência do helicóptero')).toBeInTheDocument();
    expect(screen.queryByText('Multiplicador de população')).not.toBeInTheDocument();
  });

  it('holds the save while another administrator has changed the same option', async () => {
    const user = userEvent.setup();
    sampleServer().setConflict(true);
    await renderPage();

    await chooseOption(user, 'Duração da noite', 'Curta');
    await user.click(screen.getByRole('button', { name: 'Revisar e salvar' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Conflito:/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Salvar/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await user.click(within(dialog).getByRole('button', { name: /Usar a minha/ }));

    expect(within(dialog).getByRole('button', { name: /Salvar/ })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('explains when the settings cannot be read and tries again', async () => {
    const user = userEvent.setup();
    sampleServer().setFailing(true);
    await renderWithProviders(<WorldPage />);

    expect(
      await screen.findByText('Não foi possível ler as configurações do servidor'),
    ).toBeInTheDocument();

    sampleServer().setFailing(false);
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Tudo salvo.', { exact: false })).toBeInTheDocument();
  });
});
