import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@/shared/ui/primitives/sonner';
import { axe } from '@/test/axe';
import {
  accountState,
  BAD_PASSWORD_SUFFIX,
  CODES,
  ENROLLMENT,
  http,
  HttpResponse,
  LOCKING_PASSWORD,
  makeErrorResponse,
  makeSessionInfo,
  REUSED_NEW_PASSWORD,
  server,
} from '@/test/msw';
import { renderApp } from '@/test/render-app';

const PASSWORD = 'current-passphrase';
const NEW_PASSWORD = 'a-new-passphrase';
const QR_LABEL = 'QR code para cadastrar no app autenticador';
const REVOKE_OTHERS = 'Encerrar as outras sessões';

type User = ReturnType<typeof userEvent.setup>;

// The notices live outside the screen: one left by a test would show in the next.
afterEach(() => {
  act(() => {
    toast.dismiss();
  });
});

async function openAccount() {
  const view = await renderApp('/account');
  await screen.findByRole('heading', { level: 2, name: 'Sessões' });
  await screen.findByRole('list', { name: 'Sessões abertas' });
  return view;
}

const passwordCard = () => screen.getByRole('region', { name: 'Senha' });
const totpCard = () => screen.getByRole('region', { name: 'Verificação em duas etapas' });
const sessionsCard = () => screen.getByRole('region', { name: 'Sessões' });
const sessionRows = () =>
  within(screen.getByRole('list', { name: 'Sessões abertas' })).getAllByRole('listitem');

async function fillPasswordForm(user: User, { current = PASSWORD, next = NEW_PASSWORD } = {}) {
  const card = within(passwordCard());
  await user.type(card.getByLabelText('Senha atual'), current);
  await user.type(card.getByLabelText('Nova senha'), next);
  await user.type(card.getByLabelText('Repita a nova senha'), next);
}

async function openPasswordDialog(user: User) {
  await user.click(within(totpCard()).getByRole('button', { name: 'Reconfigurar' }));
  return screen.findByRole('dialog', { name: 'Confirme sua senha' });
}

async function confirmPassword(user: User, password: string) {
  const dialog = await screen.findByRole('dialog', { name: 'Confirme sua senha' });
  await user.type(within(dialog).getByLabelText('Sua senha'), password);
  await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
}

async function askForTheCode(user: User) {
  await openPasswordDialog(user);
  await confirmPassword(user, PASSWORD);
  await user.click(await screen.findByRole('button', { name: 'Já adicionei, continuar' }));
  return screen.findByLabelText('Código de 6 dígitos');
}

async function sendCode(user: User, code: string) {
  await user.type(await screen.findByLabelText('Código de 6 dígitos'), code);
  await user.click(screen.getByRole('button', { name: 'Confirmar' }));
}

describe('the Conta screen', () => {
  it('shows who is signed in and the three cards, with the session in use marked in text', async () => {
    await openAccount();

    expect(screen.getByRole('heading', { level: 1, name: 'Conta' })).toBeInTheDocument();
    expect(screen.getByText('admin · Administrador')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Senha' })).toBeInTheDocument();
    expect(totpCard()).toHaveTextContent('Ativa');

    const rows = sessionRows();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Chrome no Windows');
    expect(rows[0]).toHaveTextContent('Esta sessão');
    expect(rows[1]).toHaveTextContent('Safari no iOS');
    expect(rows[1]).not.toHaveTextContent('Esta sessão');
    expect(rows[2]).toHaveTextContent('Firefox no Linux');
    expect(rows[1]).toHaveTextContent(/Entrou em \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · último uso há/);
  });

  it('says what the browser is when the API does not know it, and tells the IP is never shown', async () => {
    accountState.set([
      makeSessionInfo({ current: true, browser: 'Outro', os: 'Outro' }),
      makeSessionInfo({ browser: 'Outro', os: 'Android' }),
      makeSessionInfo({ browser: 'Firefox', os: 'Outro' }),
    ]);
    await openAccount();

    const rows = sessionRows();
    expect(rows[0]).toHaveTextContent('Navegador desconhecido');
    expect(rows[1]).toHaveTextContent('Navegador desconhecido no Android');
    expect(rows[2]).toHaveTextContent('Firefox');
    expect(rows[2]).not.toHaveTextContent('Firefox no');
    expect(sessionsCard()).toHaveTextContent(
      'O endereço IP de cada ação é registrado e guardado por 90 dias. Ele não aparece nesta tela.',
    );
  });

  it('says it could not load the sessions, and tries again on request', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('/api/account/sessions', () =>
        HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 }),
      ),
    );
    await renderApp('/account');
    expect(await screen.findByText(/Não foi possível carregar as sessões/)).toBeInTheDocument();

    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('list', { name: 'Sessões abertas' })).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = await openAccount();

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('changing the password', () => {
  it('sends the passwords, says it worked, clears the form and redoes the list of sessions', async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    server.use(
      http.post('/api/account/password', async ({ request }) => {
        bodies.push(await request.json());
        accountState.set(accountState.sessions().filter((session) => session.current));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAccount();

    await fillPasswordForm(user);
    await user.click(within(passwordCard()).getByRole('button', { name: 'Trocar senha' }));

    expect(
      await screen.findByText('Senha alterada. As outras sessões foram encerradas.'),
    ).toBeInTheDocument();
    expect(bodies).toEqual([{ password: PASSWORD, newPassword: NEW_PASSWORD }]);
    expect(within(passwordCard()).getByLabelText('Senha atual')).toHaveValue('');
    expect(within(passwordCard()).getByLabelText('Nova senha')).toHaveValue('');
    await waitFor(() => {
      expect(sessionRows()).toHaveLength(1);
    });
  });

  it('puts the error on the current password, keeps the new one and asks for the old one again', async () => {
    const user = userEvent.setup();
    await openAccount();

    await fillPasswordForm(user, { current: `${PASSWORD}${BAD_PASSWORD_SUFFIX}` });
    await user.click(within(passwordCard()).getByRole('button', { name: 'Trocar senha' }));

    const current = within(passwordCard()).getByLabelText('Senha atual');
    expect(await within(passwordCard()).findByText('Senha atual incorreta.')).toBeInTheDocument();
    expect(current).toBeInvalid();
    expect(current).toHaveValue('');
    expect(current).toHaveFocus();
    expect(within(passwordCard()).getByLabelText('Nova senha')).toHaveValue(NEW_PASSWORD);
    expect(within(passwordCard()).getByLabelText('Repita a nova senha')).toHaveValue(NEW_PASSWORD);
    expect(screen.queryByText(/Senha alterada/)).not.toBeInTheDocument();
  });

  it('checks the fields before sending anything, and sends nothing when one is wrong', async () => {
    const user = userEvent.setup();
    const sent = vi.fn();
    server.use(
      http.post('/api/account/password', () => {
        sent();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAccount();
    const card = within(passwordCard());

    await user.click(card.getByRole('button', { name: 'Trocar senha' }));
    expect(await card.findByText('Digite a senha atual.')).toBeInTheDocument();
    expect(card.getByText('A senha precisa ter de 12 a 128 caracteres.')).toBeInTheDocument();

    await user.type(card.getByLabelText('Senha atual'), PASSWORD);
    await user.type(card.getByLabelText('Nova senha'), NEW_PASSWORD);
    await user.type(card.getByLabelText('Repita a nova senha'), 'different-passphrase');
    await user.click(card.getByRole('button', { name: 'Trocar senha' }));

    expect((await card.findAllByText('As senhas não são iguais.')).length).toBeGreaterThan(0);
    expect(card.getByLabelText('Repita a nova senha')).toBeInvalid();
    expect(sent).not.toHaveBeenCalled();
  });

  it('checks the rules of the new password while the person types', async () => {
    const user = userEvent.setup();
    await openAccount();
    const card = within(passwordCard());
    const rules = card.getByRole('list', { name: 'Requisitos da nova senha' });
    expect(within(rules).getByText('Entre 12 e 128 caracteres')).toHaveTextContent('falta cumprir');

    await user.type(card.getByLabelText('Senha atual'), NEW_PASSWORD);
    await user.type(card.getByLabelText('Nova senha'), NEW_PASSWORD);

    expect(within(rules).getByText('Entre 12 e 128 caracteres')).toHaveTextContent(': cumprido');
    expect(within(rules).getByText('Diferente da senha atual')).toHaveTextContent(': recusada');
  });

  it('marks the rule when the API says the new password is the current one', async () => {
    const user = userEvent.setup();
    await openAccount();

    await fillPasswordForm(user, { next: REUSED_NEW_PASSWORD });
    await user.click(within(passwordCard()).getByRole('button', { name: 'Trocar senha' }));

    const rules = within(passwordCard()).getByRole('list', { name: 'Requisitos da nova senha' });
    expect(
      await within(passwordCard()).findByText(/A senha nova não pode ser igual à atual/),
    ).toBeInTheDocument();
    expect(within(rules).getByText('Diferente da senha atual')).toHaveTextContent(': recusada');
  });

  it('empties the form and tells until when the account is locked', async () => {
    const user = userEvent.setup();
    await openAccount();

    await fillPasswordForm(user, { current: LOCKING_PASSWORD });
    await user.click(within(passwordCard()).getByRole('button', { name: 'Trocar senha' }));

    const banner = await screen.findByText('Conta bloqueada por enquanto');
    expect(banner.closest('[role="alert"]')).toHaveTextContent(/às \d{2}:\d{2}/);
    expect(within(passwordCard()).getByLabelText('Senha atual')).toHaveValue('');
    expect(within(passwordCard()).getByLabelText('Nova senha')).toHaveValue('');
  });

  it('tells the person to wait when the address made too many tries', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/account/password', () =>
        HttpResponse.json(makeErrorResponse({ code: 'RATE_LIMITED' }), { status: 429 }),
      ),
    );
    await openAccount();

    await fillPasswordForm(user);
    await user.click(within(passwordCard()).getByRole('button', { name: 'Trocar senha' }));

    expect(
      await within(passwordCard()).findByText(
        'Muitas tentativas deste endereço. Espere um minuto.',
      ),
    ).toBeInTheDocument();
  });
});

describe('reconfiguring the authenticator', () => {
  it('asks for the password with the focus on the field, and keeps asking on a wrong one', async () => {
    const user = userEvent.setup();
    await openAccount();

    const dialog = await openPasswordDialog(user);

    const field = within(dialog).getByLabelText('Sua senha');
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('autocomplete', 'current-password');
    expect(field).toHaveAttribute('type', 'password');
    await user.type(field, `${PASSWORD}${BAD_PASSWORD_SUFFIX}`);
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    expect(await within(dialog).findByText('Senha incorreta.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Confirme sua senha' })).toBeInTheDocument();
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(screen.queryByRole('img', { name: QR_LABEL })).not.toBeInTheDocument();
  });

  it('shows the key after the password, takes the right code and the key goes away', async () => {
    const user = userEvent.setup();
    await openAccount();
    await openPasswordDialog(user);

    await confirmPassword(user, PASSWORD);

    expect(await screen.findByRole('img', { name: QR_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Chave manual' })).toHaveTextContent(
      'ABCD EFGH AAAA AAAA',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Já adicionei, continuar' }));
    await sendCode(user, CODES.right);

    expect(
      await screen.findByText('Autenticador trocado. As outras sessões foram encerradas.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: QR_LABEL })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(ENROLLMENT.secret);
    expect(document.body).not.toHaveTextContent('ABCD EFGH');
    expect(within(totpCard()).getByRole('button', { name: 'Reconfigurar' })).toBeInTheDocument();
    await waitFor(() => {
      expect(sessionRows()).toHaveLength(1);
    });
  });

  it('keeps neither the password nor the key in the cache, the address or the storage', async () => {
    const user = userEvent.setup();
    const { queryClient, router } = await openAccount();
    await openPasswordDialog(user);

    await confirmPassword(user, PASSWORD);
    await screen.findByRole('img', { name: QR_LABEL });

    const cache = JSON.stringify([
      queryClient.getQueryCache().getAll(),
      queryClient.getMutationCache().getAll(),
    ]);
    for (const secret of [PASSWORD, ENROLLMENT.secret, ENROLLMENT.otpauthUri]) {
      expect(cache).not.toContain(secret);
      expect(router.state.location.href).not.toContain(secret);
      expect(JSON.stringify(localStorage)).not.toContain(secret);
      expect(JSON.stringify(sessionStorage)).not.toContain(secret);
    }
  });

  it('cancelling in the middle changes nothing: the code is never sent and the key is gone', async () => {
    const user = userEvent.setup();
    const confirmed = vi.fn();
    server.use(
      http.post('/api/account/totp/confirm', () => {
        confirmed();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAccount();
    await openPasswordDialog(user);
    await confirmPassword(user, PASSWORD);
    await screen.findByRole('img', { name: QR_LABEL });

    await user.click(within(totpCard()).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('img', { name: QR_LABEL })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ABCD EFGH');
    expect(within(totpCard()).getByRole('button', { name: 'Reconfigurar' })).toBeInTheDocument();
    expect(confirmed).not.toHaveBeenCalled();
    expect(sessionRows()).toHaveLength(3);
  });

  it('says the code is wrong and keeps the key on screen', async () => {
    const user = userEvent.setup();
    await openAccount();
    await askForTheCode(user);

    await sendCode(user, CODES.wrong);

    expect(await screen.findByText(/Código inválido/)).toBeInTheDocument();
    expect(screen.queryByText(/Autenticador trocado/)).not.toBeInTheDocument();
    expect(within(totpCard()).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });

  it('closes the dialog and shows the lock when the password gets the account locked', async () => {
    const user = userEvent.setup();
    await openAccount();
    await openPasswordDialog(user);

    await confirmPassword(user, LOCKING_PASSWORD);

    expect(await screen.findByText('Conta bloqueada por enquanto')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: QR_LABEL })).not.toBeInTheDocument();
  });

  it('shows the lock and drops the key when wrong codes lock the account', async () => {
    const user = userEvent.setup();
    await openAccount();
    await askForTheCode(user);

    await sendCode(user, CODES.locks);

    expect(await screen.findByText('Conta bloqueada por enquanto')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ABCD EFGH');
    expect(within(totpCard()).getByRole('button', { name: 'Reconfigurar' })).toBeInTheDocument();
  });

  it('asks for the password again when the key expired before the code was confirmed', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/account/totp/confirm', () =>
        HttpResponse.json(makeErrorResponse({ code: 'CONFLICT' }), { status: 409 }),
      ),
    );
    await openAccount();
    await askForTheCode(user);

    await sendCode(user, CODES.right);

    expect(await screen.findByRole('dialog', { name: 'Confirme sua senha' })).toBeInTheDocument();
    expect(screen.getByText(/O QR code venceu/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('ABCD EFGH');
  });
});

describe('the sessions', () => {
  it('asks before ending the others, then ends them, says how many and redoes the list', async () => {
    const user = userEvent.setup();
    await openAccount();

    await user.click(within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS }));
    const dialog = await screen.findByRole('dialog', { name: 'Encerrar as outras sessões?' });
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Encerrar as outras' }));

    expect(await screen.findByText('2 outras sessões encerradas')).toBeInTheDocument();
    await waitFor(() => {
      expect(sessionRows()).toHaveLength(1);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('does nothing when the person cancels', async () => {
    const user = userEvent.setup();
    const revoked = vi.fn();
    server.use(
      http.post('/api/account/sessions/revoke-others', () => {
        revoked();
        return HttpResponse.json({ revoked: 0 });
      }),
    );
    await openAccount();

    await user.click(within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancelar' }),
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(revoked).not.toHaveBeenCalled();
    expect(sessionRows()).toHaveLength(3);
  });

  it('says "1 outra sessão" in the singular', async () => {
    const user = userEvent.setup();
    accountState.set(accountState.sessions().slice(0, 2));
    await openAccount();

    await user.click(within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Encerrar as outras',
      }),
    );

    expect(await screen.findByText('1 outra sessão encerrada')).toBeInTheDocument();
  });

  it('has the button unavailable when there are no other sessions', async () => {
    const user = userEvent.setup();
    accountState.set(accountState.sessions().slice(0, 1));
    await openAccount();

    const button = within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS });
    await user.click(button);

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the dialog open with the message when ending the sessions fails', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/account/sessions/revoke-others', () =>
        HttpResponse.json(makeErrorResponse({ code: 'INTERNAL_ERROR' }), { status: 500 }),
      ),
    );
    await openAccount();

    await user.click(within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Encerrar as outras',
      }),
    );

    expect(await screen.findByText(/Algo deu errado do nosso lado/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('has no accessibility violations in the dialogs', async () => {
    const user = userEvent.setup();
    await openAccount();

    await user.click(within(sessionsCard()).getByRole('button', { name: REVOKE_OTHERS }));
    expect(await axe(await screen.findByRole('dialog'))).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await openPasswordDialog(user);
    expect(await axe(screen.getByRole('dialog'))).toHaveNoViolations();
  });
});
