import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { installMatchMedia } from '@/test/match-media';
import {
  authState,
  BAD_PASSWORD_SUFFIX,
  CODES,
  http,
  HttpResponse,
  makeErrorResponse,
  server,
  USERS,
} from '@/test/msw';
import { renderApp } from '@/test/render-app';

const PAINEL = 'Boas-vindas, sobrevivente.';
const PASSWORD = 'a-good-passphrase';

// What a person does on the first screen: the user, the password, Enter.
async function signIn(
  user: ReturnType<typeof userEvent.setup>,
  username: string,
  password = PASSWORD,
) {
  await user.type(await screen.findByLabelText('Usuário'), username);
  await user.type(screen.getByLabelText('Senha'), password);
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
}

async function typeCode(user: ReturnType<typeof userEvent.setup>, code: string) {
  await user.type(await screen.findByLabelText('Código de 6 dígitos'), code);
  await user.click(screen.getByRole('button', { name: 'Verificar' }));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('password, then code', () => {
  it('takes the person to where they were going', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    const { router } = await renderApp('/mods');

    // The guard sent the person here, remembering the address.
    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ redirect: '/mods' });

    await signIn(user, USERS.withCode);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login/2fa');
    expect(router.state.location.search).toMatchObject({ redirect: '/mods' });

    await typeCode(user, CODES.right);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/mods');
    expect(screen.getByRole('link', { name: /Administrador/ })).toHaveTextContent('ana');
  });

  it('goes to the Painel when there was no address to go back to', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await signIn(user, USERS.withCode);
    await typeCode(user, CODES.right);

    expect(await screen.findByRole('heading', { level: 1, name: PAINEL })).toBeInTheDocument();
  });

  it('works on a phone, with the same screens', async () => {
    const user = userEvent.setup();
    installMatchMedia(375);
    authState.signedOut();
    await renderApp('/login');

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    await signIn(user, USERS.withCode);
    await typeCode(user, CODES.right);

    expect(await screen.findByRole('heading', { level: 1, name: PAINEL })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conta de ana' })).toBeInTheDocument();
  });

  it('sends a new user to the first access, carrying the address', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    const { router } = await renderApp('/login?redirect=/mods');

    await signIn(user, USERS.firstAccess);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Crie sua senha' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/first-access/password');
    expect(router.state.location.search).toMatchObject({ redirect: '/mods' });
  });

  it('keeps an external redirect out of the whole path', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    const { router } = await renderApp(`/login?redirect=${encodeURIComponent('//site.com')}`);

    await signIn(user, USERS.withCode);
    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });
    expect(router.state.location.search.redirect).toBeUndefined();

    await typeCode(user, CODES.right);
    expect(await screen.findByRole('heading', { level: 1, name: PAINEL })).toBeInTheDocument();
  });
});

describe('wrong password', () => {
  it('says so, announces it, clears the password and keeps the user', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await signIn(user, USERS.withCode, `${PASSWORD}${BAD_PASSWORD_SUFFIX}`);

    expect(await screen.findByRole('alert')).toHaveTextContent('Usuário ou senha incorretos.');
    expect(screen.getByLabelText('Usuário')).toHaveValue(USERS.withCode);
    const password = screen.getByLabelText('Senha');
    expect(password).toHaveValue('');
    expect(password).toHaveFocus();
    expect(password).toBeInvalid();
  });

  it('gives a name the API would refuse the same answer, without asking it', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    let asked = false;
    server.use(
      http.post('/api/auth/login', () => {
        asked = true;
        return HttpResponse.json({ next: 'totp' });
      }),
    );
    await renderApp('/login');

    await signIn(user, 'a');

    expect(await screen.findByRole('alert')).toHaveTextContent('Usuário ou senha incorretos.');
    expect(asked).toBe(false);
  });

  it('asks for what is missing and focuses the first empty field', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await user.click(await screen.findByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('Digite o usuário.')).toBeInTheDocument();
    expect(screen.getByText('Digite a senha.')).toBeInTheDocument();
    expect(screen.getByLabelText('Usuário')).toHaveFocus();
  });

  it('does not send twice when the button is clicked twice', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    let calls = 0;
    server.use(
      http.post('/api/auth/login', async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
        authState.set({ state: 'totp_required' });
        return HttpResponse.json({ next: 'totp' });
      }),
    );
    await renderApp('/login');

    await user.type(await screen.findByLabelText('Usuário'), USERS.withCode);
    await user.type(screen.getByLabelText('Senha'), PASSWORD);
    const button = screen.getByRole('button', { name: 'Entrar' });
    await user.dblClick(button);

    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });
    expect(calls).toBe(1);
  });

  it('tells the person to wait when the address made too many attempts', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await signIn(user, USERS.rateLimited);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Muitas tentativas deste endereço. Espere um minuto.',
    );
  });

  it('says the service is out when the API does not answer', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    server.use(http.post('/api/auth/login', () => HttpResponse.error()));
    await renderApp('/login');

    await signIn(user, USERS.withCode);

    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o painel');
  });

  it('never puts the password in the address or in the browser storage', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    const { router, queryClient } = await renderApp('/login');

    await signIn(user, USERS.withCode);
    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });

    expect(router.state.location.href).not.toContain(PASSWORD);
    expect(JSON.stringify(localStorage)).not.toContain(PASSWORD);
    expect(JSON.stringify(queryClient.getMutationCache().getAll())).not.toContain(PASSWORD);
  });
});

describe('lock', () => {
  it('shows until when, in Brasília time, and no "forgot my password"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T17:17:00.000Z'));
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await signIn(user, USERS.locked);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conta bloqueada por enquanto' }),
    ).toBeInTheDocument();
    expect(screen.getByText('14:32')).toBeInTheDocument();
    expect(screen.getByText('até poder tentar de novo')).toBeInTheDocument();
    expect(screen.queryByText(/esqueci/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('brings the form back when the time comes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T17:31:59.700Z'));
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await signIn(user, USERS.locked);
    await screen.findByRole('heading', { level: 1, name: 'Conta bloqueada por enquanto' });

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
  });

  it('is shown after the code too, when that is what locked the account', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T17:17:00.000Z'));
    const user = userEvent.setup();
    authState.signedOut();
    await renderApp('/login');

    await signIn(user, USERS.withCode);
    await typeCode(user, CODES.locks);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Conta bloqueada por enquanto' }),
    ).toBeInTheDocument();
    expect(screen.getByText('14:32')).toBeInTheDocument();
  });
});

describe('wrong code', () => {
  async function openCodeScreen(user: ReturnType<typeof userEvent.setup>) {
    authState.signedOut();
    await renderApp('/login');
    await signIn(user, USERS.withCode);
    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });
  }

  it('says so, keeps the digits and does not send the same code again', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.post('/api/auth/totp', () => {
        calls += 1;
        return HttpResponse.json(makeErrorResponse({ code: 'INVALID_CODE' }), { status: 401 });
      }),
    );
    await openCodeScreen(user);

    await typeCode(user, CODES.wrong);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Código inválido. Confira se o horário do celular está certo.',
    );
    expect(screen.getByLabelText('Código de 6 dígitos')).toHaveValue(CODES.wrong);
    expect(screen.getByLabelText('Código de 6 dígitos')).toBeInvalid();

    await user.click(screen.getByRole('button', { name: 'Verificar' }));
    expect(calls).toBe(1);
  });

  it('clears the message once the person types again', async () => {
    const user = userEvent.setup();
    await openCodeScreen(user);
    await typeCode(user, CODES.wrong);
    await screen.findByRole('alert');

    await user.keyboard('{Backspace}');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not send a code that is not complete', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.post('/api/auth/totp', () => {
        calls += 1;
        return HttpResponse.json({ state: 'anonymous' });
      }),
    );
    await openCodeScreen(user);

    await user.type(screen.getByLabelText('Código de 6 dígitos'), '123');
    const button = screen.getByRole('button', { name: 'Verificar' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.click(button);

    expect(calls).toBe(0);
  });

  it('accepts only digits and suggests the code from the authenticator', async () => {
    const user = userEvent.setup();
    await openCodeScreen(user);
    const input = screen.getByLabelText('Código de 6 dígitos');

    await user.type(input, '12ab34');

    expect(input).toHaveValue('1234');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
  });

  it('starts again from the password when the 10 minutes ran out', async () => {
    const user = userEvent.setup();
    await openCodeScreen(user);
    authState.signedOut();

    await typeCode(user, CODES.right);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' }),
    ).toBeInTheDocument();
  });

  it('goes back to the login with "Voltar"', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    const { router } = await renderApp('/login');
    await signIn(user, USERS.withCode);
    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });

    await user.click(screen.getByRole('link', { name: 'Voltar' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });
});

describe('expired session', () => {
  it('shows the notice with the form, and goes back to where the person was', async () => {
    const user = userEvent.setup();
    authState.set({ state: 'anonymous', reason: 'expired' });
    const { router } = await renderApp('/mods');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/depois de 30 dias sem uso/)).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ redirect: '/mods', reason: 'expired' });

    await signIn(user, USERS.withCode);
    await typeCode(user, CODES.right);

    expect(await screen.findByRole('heading', { level: 1, name: 'Mods' })).toBeInTheDocument();
  });

  it('shows the plain login when the reason is anything else', async () => {
    authState.signedOut();
    await renderApp('/login?reason=other');

    expect(await screen.findByRole('heading', { level: 1, name: 'Entrar' })).toBeInTheDocument();
  });
});

describe('accessibility', () => {
  it.each([
    ['a computer', 1280],
    ['a phone', 375],
  ])('has no violations on the four screens, on %s', async (_name, width) => {
    installMatchMedia(width);
    const user = userEvent.setup();
    authState.signedOut();

    const login = await renderApp('/login');
    await screen.findByRole('heading', { level: 1, name: 'Entrar' });
    expect(await axe(login.container)).toHaveNoViolations();
    login.unmount();

    const expired = await renderApp('/login?reason=expired');
    await screen.findByRole('heading', { level: 1, name: 'Sua sessão expirou' });
    expect(await axe(expired.container)).toHaveNoViolations();
    expired.unmount();

    const code = await renderApp('/login');
    await signIn(user, USERS.withCode);
    await screen.findByRole('heading', { level: 1, name: 'Verificação em duas etapas' });
    expect(await axe(code.container)).toHaveNoViolations();
    code.unmount();

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T17:17:00.000Z'));
    authState.signedOut();
    const locked = await renderApp('/login');
    await signIn(user, USERS.locked);
    await screen.findByRole('heading', { level: 1, name: 'Conta bloqueada por enquanto' });
    expect(await axe(locked.container)).toHaveNoViolations();
  });

  it('has no violations with the error of the password showing', async () => {
    const user = userEvent.setup();
    authState.signedOut();
    const { container } = await renderApp('/login');

    await signIn(user, USERS.withCode, `${PASSWORD}${BAD_PASSWORD_SUFFIX}`);
    await screen.findByRole('alert');

    expect(await axe(container)).toHaveNoViolations();
  });
});
