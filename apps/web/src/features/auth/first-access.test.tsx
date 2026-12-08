import { encode } from 'uqr';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { installMatchMedia } from '@/test/match-media';
import {
  authState,
  CODES,
  ENROLLMENT,
  http,
  HttpResponse,
  makeErrorResponse,
  server,
  spyOnLogout,
  TEMPORARY_PASSWORD,
} from '@/test/msw';
import { renderApp } from '@/test/render-app';

const PAINEL = 'Boas-vindas, sobrevivente.';
const NEW_PASSWORD = 'a-new-passphrase';
const QR_LABEL = 'QR code para cadastrar no app autenticador';

type User = ReturnType<typeof userEvent.setup>;

async function savePassword(user: User, password: string, confirmation = password) {
  await user.type(await screen.findByLabelText('Nova senha'), password);
  await user.type(screen.getByLabelText('Repita a nova senha'), confirmation);
  await user.click(screen.getByRole('button', { name: 'Salvar e continuar' }));
}

async function typeCode(user: User, code: string) {
  await user.type(await screen.findByLabelText('Código de 6 dígitos'), code);
  await user.click(screen.getByRole('button', { name: 'Confirmar' }));
}

async function openConfirmation(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Já adicionei, continuar' }));
  await screen.findByRole('heading', { level: 1, name: 'Confirme o código' });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('step password', () => {
  async function open(path = '/first-access/password') {
    authState.set({ state: 'first_access', step: 'password' });
    return renderApp(path);
  }

  it('shows the rules and the three stages before anything is typed', async () => {
    await open();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Crie sua senha' }),
    ).toBeInTheDocument();
    const rules = screen.getByRole('list', { name: 'Regras da senha' });
    expect(within(rules).getByText('Entre 12 e 128 caracteres')).toBeInTheDocument();
    expect(within(rules).getByText('Diferente da senha temporária')).toBeInTheDocument();
    expect(within(rules).getAllByText('(pendente)')).toHaveLength(2);
    const stages = screen.getByRole('list', { name: 'Primeiro acesso' });
    expect(
      within(stages)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Senha', 'App autenticador', 'Confirmar']);
    expect(within(stages).getByText('Senha').closest('li')).toHaveAttribute('aria-current', 'step');
  });

  it('asks for a new password the browser does not fill with the old one', async () => {
    await open();

    expect(await screen.findByLabelText('Nova senha')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    expect(screen.getByLabelText('Repita a nova senha')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
  });

  it('marks the length rule as met while the person types', async () => {
    const user = userEvent.setup();
    await open();

    await user.type(await screen.findByLabelText('Nova senha'), NEW_PASSWORD);

    const rules = screen.getByRole('list', { name: 'Regras da senha' });
    expect(within(rules).getByText('(ok)')).toBeInTheDocument();
  });

  it('says what is wrong with a short password, without asking the API', async () => {
    const user = userEvent.setup();
    let asked = false;
    server.use(
      http.post('/api/auth/first-access/password', () => {
        asked = true;
        return HttpResponse.json({ state: 'first_access', step: 'totp' });
      }),
    );
    await open();

    await savePassword(user, 'short');

    expect(
      await screen.findByText('A senha precisa ter de 12 a 128 caracteres.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Nova senha')).toBeInvalid();
    expect(screen.getByLabelText('Nova senha')).toHaveFocus();
    expect(asked).toBe(false);
  });

  it('says when the two passwords are not the same', async () => {
    const user = userEvent.setup();
    await open();

    await savePassword(user, NEW_PASSWORD, `${NEW_PASSWORD}x`);

    expect(await screen.findByText('As senhas não são iguais.')).toBeInTheDocument();
    expect(screen.getByLabelText('Repita a nova senha')).toBeInvalid();
  });

  it('translates the refusal of the temporary password and marks its rule', async () => {
    const user = userEvent.setup();
    await open();

    await savePassword(user, TEMPORARY_PASSWORD);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A senha nova não pode ser igual à atual nem à temporária.',
    );
    const rules = screen.getByRole('list', { name: 'Regras da senha' });
    expect(within(rules).getByText('(recusada)')).toBeInTheDocument();
    expect(screen.getByLabelText('Nova senha')).toHaveFocus();
    expect(screen.getByLabelText('Repita a nova senha')).toHaveValue('');
  });

  it('goes to the step of the authenticator, keeping the address', async () => {
    const user = userEvent.setup();
    const { router } = await open('/first-access/password?redirect=/mods');

    await savePassword(user, NEW_PASSWORD);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conecte o app autenticador' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/first-access/totp');
    expect(router.state.location.search).toMatchObject({ redirect: '/mods' });
  });

  it('never keeps the password in the address, the storage or the cache', async () => {
    const user = userEvent.setup();
    const { router, queryClient } = await open();

    await savePassword(user, NEW_PASSWORD);
    await screen.findByRole('heading', { level: 1, name: 'Conecte o app autenticador' });

    expect(router.state.location.href).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(localStorage)).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(queryClient.getMutationCache().getAll())).not.toContain(NEW_PASSWORD);
    expect(JSON.stringify(queryClient.getQueryCache().getAll())).not.toContain(NEW_PASSWORD);
  });

  it('follows the API when the step was already done in another tab', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/auth/first-access/password', () => {
        authState.set({ state: 'first_access', step: 'totp' });
        return HttpResponse.json(makeErrorResponse({ code: 'CONFLICT' }), { status: 409 });
      }),
    );
    const { router } = await open();

    await savePassword(user, NEW_PASSWORD);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conecte o app autenticador' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/first-access/totp');
  });

  it('goes back to the login when the session ended meanwhile', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/auth/first-access/password', () => {
        authState.signedOut();
        return HttpResponse.json(makeErrorResponse({ code: 'UNAUTHORIZED' }), { status: 401 });
      }),
    );
    const { router } = await open();

    await savePassword(user, NEW_PASSWORD);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('tells that the temporary password ran out', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/auth/first-access/password', () =>
        HttpResponse.json(makeErrorResponse({ code: 'TEMPORARY_PASSWORD_EXPIRED' }), {
          status: 400,
        }),
      ),
    );
    await open();

    await savePassword(user, NEW_PASSWORD);

    expect(await screen.findByRole('alert')).toHaveTextContent('A senha temporária venceu.');
  });
});

describe('step totp', () => {
  async function open(path = '/first-access/totp') {
    authState.set({ state: 'first_access', step: 'totp' });
    return renderApp(path);
  }

  it('draws the QR code as a labeled svg and shows the key in groups of four', async () => {
    await open();

    const qr = await screen.findByRole('img', { name: QR_LABEL });
    expect(qr.tagName.toLowerCase()).toBe('svg');
    const key = screen.getByRole('group', { name: 'Chave manual' });
    expect(key).toHaveTextContent('ABCD EFGH AAAA AAAA');
    expect(screen.getByRole('list', { name: 'Primeiro acesso' })).toBeInTheDocument();
  });

  it('asks for the key as a mutation, once, and keeps it out of the query cache', async () => {
    let calls = 0;
    server.use(
      http.post('/api/auth/first-access/totp', () => {
        calls += 1;
        return HttpResponse.json(ENROLLMENT);
      }),
    );
    const { queryClient } = await open();
    await screen.findByRole('img', { name: QR_LABEL });

    expect(calls).toBe(1);
    expect(JSON.stringify(queryClient.getQueryCache().getAll())).not.toContain(ENROLLMENT.secret);
    expect(JSON.stringify(queryClient.getMutationCache().getAll())).not.toContain(
      ENROLLMENT.secret,
    );
    expect(JSON.stringify(localStorage)).not.toContain(ENROLLMENT.secret);
  });

  it('copies the key without spaces and announces it', async () => {
    const user = userEvent.setup();
    await open();

    await user.click(await screen.findByRole('button', { name: 'Copiar chave' }));

    expect(await navigator.clipboard.readText()).toBe(ENROLLMENT.secret);
    expect(screen.getByRole('status')).toHaveTextContent('Chave copiada');
    expect(screen.getByRole('button', { name: 'Copiar chave' })).toHaveTextContent('Copiado');
  });

  it('says so when the browser does not let the key be copied', async () => {
    const user = userEvent.setup();
    await open();
    const button = await screen.findByRole('button', { name: 'Copiar chave' });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));

    await user.click(button);

    expect(await screen.findByText(/Não foi possível copiar/)).toBeInTheDocument();
  });

  it('offers no link to open the app on a computer', async () => {
    await open();
    await screen.findByRole('img', { name: QR_LABEL });

    expect(screen.queryByRole('link', { name: 'Abrir no app autenticador' })).toBeNull();
  });

  it('offers the otpauth link on a phone', async () => {
    installMatchMedia(375);
    await open();

    const link = await screen.findByRole('link', { name: 'Abrir no app autenticador' });
    expect(link).toHaveAttribute('href', ENROLLMENT.otpauthUri);
  });

  it('shows the same key again after a reload, because the API gives back the pending one', async () => {
    const first = await open();
    await screen.findByRole('img', { name: QR_LABEL });
    first.unmount();

    await open();

    expect(await screen.findByRole('group', { name: 'Chave manual' })).toHaveTextContent(
      'ABCD EFGH AAAA AAAA',
    );
  });

  it('goes from the QR code to the code and out of the first access when it is right', async () => {
    const user = userEvent.setup();
    const { router } = await open('/first-access/totp?redirect=/mods');

    await openConfirmation(user);
    expect(screen.queryByRole('group', { name: 'Chave manual' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Código de 6 dígitos')).toHaveFocus();
    await typeCode(user, CODES.right);

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/mods');
    expect(document.body).not.toHaveTextContent(ENROLLMENT.secret);
    expect(document.body).not.toHaveTextContent('ABCD EFGH');
    expect(screen.queryByRole('img', { name: QR_LABEL })).not.toBeInTheDocument();
  });

  it('goes to the Painel when there was no address to go back to', async () => {
    const user = userEvent.setup();
    await open();

    await openConfirmation(user);
    await typeCode(user, CODES.right);

    expect(await screen.findByRole('heading', { level: 1, name: PAINEL })).toBeInTheDocument();
  });

  it('says a wrong code is wrong, keeps the digits and stays on the screen', async () => {
    const user = userEvent.setup();
    await open();

    await openConfirmation(user);
    await typeCode(user, CODES.wrong);

    expect(await screen.findByRole('alert')).toHaveTextContent('Código inválido.');
    expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue(CODES.wrong);
    expect(screen.getByLabelText('Código de 6 dígitos')).toBeInvalid();
  });

  it('shows the lock when the wrong codes lock the account', async () => {
    // The mocked lock ends at a fixed time: without this the test expires with the clock.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T17:17:00.000Z'));
    const user = userEvent.setup();
    await open();

    await openConfirmation(user);
    await typeCode(user, CODES.locks);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conta bloqueada por enquanto' }),
    ).toBeInTheDocument();
  });

  it('offers a new QR code when the pending key expired', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/auth/first-access/totp/confirm', () =>
        HttpResponse.json(makeErrorResponse({ code: 'CONFLICT' }), { status: 409 }),
      ),
    );
    await open();

    await openConfirmation(user);
    await typeCode(user, CODES.right);

    expect(await screen.findByRole('alert')).toHaveTextContent('Este QR code venceu.');
    expect(screen.queryByLabelText('Código de 6 dígitos')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Gerar um novo QR code' }));

    expect(await screen.findByRole('img', { name: QR_LABEL })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Conecte o app autenticador' }),
    ).toBeInTheDocument();
  });

  it('lets the person try again when the key could not be generated', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('/api/auth/first-access/totp', () => HttpResponse.error(), { once: true }),
    );
    await open();

    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o painel');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('img', { name: QR_LABEL })).toBeInTheDocument();
  });
});

describe('leaving', () => {
  it.each(['password', 'totp'] as const)(
    'is possible in the middle, at the step %s',
    async (step) => {
      const user = userEvent.setup();
      const signedOut = spyOnLogout();
      authState.set({ state: 'first_access', step });
      const { router } = await renderApp(`/first-access/${step}`);

      await user.click(await screen.findByRole('button', { name: 'Sair' }));

      expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
      expect(signedOut).toHaveBeenCalledTimes(1);
      expect(router.state.location.pathname).toBe('/login');
    },
  );
});

describe('the address of the step', () => {
  it('takes the wrong step to the one the API says, keeping the address', async () => {
    authState.set({ state: 'first_access', step: 'totp' });
    const { router } = await renderApp('/first-access/password?redirect=/mods');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conecte o app autenticador' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/first-access/totp');
    expect(router.state.location.search).toMatchObject({ redirect: '/mods' });
  });

  it('takes a step that does not exist to the right one', async () => {
    authState.set({ state: 'first_access', step: 'password' });
    const { router } = await renderApp('/first-access/two-factor');

    await screen.findByRole('heading', { level: 1, name: 'Crie sua senha' });
    expect(router.state.location.pathname).toBe('/first-access/password');
  });

  it('takes an active session away from the first access', async () => {
    const { router } = await renderApp('/first-access/totp?redirect=/mods');

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/mods');
  });

  it('takes a session that waits for the code to the code screen', async () => {
    authState.set({ state: 'totp_required' });
    await renderApp('/first-access/password');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' }),
    ).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it.each([
    { name: 'password, on a computer', step: 'password', width: 1280 },
    { name: 'password, on a phone', step: 'password', width: 375 },
    { name: 'totp, on a computer', step: 'totp', width: 1280 },
    { name: 'totp, on a phone', step: 'totp', width: 375 },
  ] as const)('has no violations at the step $name', async ({ step, width }) => {
    installMatchMedia(width);
    authState.set({ state: 'first_access', step });
    const { container } = await renderApp(`/first-access/${step}`);
    if (step === 'totp') await screen.findByRole('img', { name: QR_LABEL });
    else await screen.findByLabelText('Nova senha');

    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no violations at the code screen', async () => {
    const user = userEvent.setup();
    authState.set({ state: 'first_access', step: 'totp' });
    const { container } = await renderApp('/first-access/totp');

    await openConfirmation(user);

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('the QR code', () => {
  it('draws the matrix that the library makes for the address', async () => {
    authState.set({ state: 'first_access', step: 'totp' });
    await renderApp('/first-access/totp');

    const svg = await screen.findByRole('img', { name: QR_LABEL });
    const { data, size } = encode(ENROLLMENT.otpauthUri, { border: 0 });
    expect(svg).toHaveAttribute('viewBox', `0 0 ${size} ${size}`);

    const drawn = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
    const squares = svg.querySelector('path')?.getAttribute('d') ?? '';
    for (const [, x, y] of squares.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
      const row = drawn[Number(y)];
      if (row) row[Number(x)] = true;
    }
    expect(drawn).toEqual(data);
  });
});
