import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { MockAccountRepository } from '../mock/repository';
import { getAccountRepository } from '../repository';

import { AccountPage } from './AccountPage';

function sampleServer(): MockAccountRepository {
  const repository = getAccountRepository();
  if (!(repository instanceof MockAccountRepository)) throw new Error('Expected the sample server');
  return repository;
}

async function renderPage() {
  const view = await renderWithProviders(<AccountPage />);
  await screen.findByRole('heading', { level: 2, name: 'Sessões' });
  return view;
}

beforeEach(() => {
  sampleServer().reset();
});

describe('AccountPage', () => {
  it('shows the password, the two-step verification and the sessions', async () => {
    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Conta' })).toBeInTheDocument();
    expect(screen.getByText('ray · administradora')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Senha' })).toBeInTheDocument();
    expect(screen.getByText('Ativa')).toBeInTheDocument();
    expect(screen.getByText('Esta sessão')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderPage();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('checks the rules of the new password while the person types, and the repetition', async () => {
    const user = userEvent.setup();
    await renderPage();
    const rules = screen.getByRole('list', { name: 'Requisitos da nova senha' });
    expect(within(rules).getAllByText(': falta cumprir')).toHaveLength(2);

    await user.type(screen.getByLabelText('Nova senha'), 'abcdefghijk1');
    expect(within(rules).getAllByText(': cumprido')).toHaveLength(2);

    await user.type(screen.getByLabelText('Repita a nova senha'), 'abc');
    expect(screen.getByRole('alert')).toHaveTextContent('As senhas não são iguais.');
    expect(screen.getByLabelText('Repita a nova senha')).toBeInvalid();
  });

  it('sends the focus to the first field that is not ready, and changes the password when all are', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));
    expect(screen.getByLabelText('Senha atual')).toHaveFocus();

    await user.type(screen.getByLabelText('Senha atual'), 'senha-antiga');
    await user.type(screen.getByLabelText('Nova senha'), 'abcdefghijk1');
    await user.type(screen.getByLabelText('Repita a nova senha'), 'abcdefghijk1');
    await user.click(screen.getByRole('button', { name: 'Trocar senha' }));

    expect(await screen.findByText('Senha trocada')).toBeInTheDocument();
    expect(screen.getByLabelText('Senha atual')).toHaveValue('');
  });

  it('ends one session, then the others', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole('button', { name: 'Encerrar a sessão de Safari no iPhone' }));
    await screen.findByText('Sessão de Safari no iPhone encerrada');
    expect(screen.queryByText('Safari no iPhone')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Encerrar as outras' }));

    expect(await screen.findByText('As outras sessões foram encerradas')).toBeInTheDocument();
    expect(screen.queryByText('Firefox no Linux')).not.toBeInTheDocument();
    expect(screen.getByText('Chrome no Windows')).toBeInTheDocument();
  });
});
