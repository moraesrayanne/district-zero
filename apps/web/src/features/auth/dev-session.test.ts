import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

// Silences the notice the module prints when it is on.
vi.spyOn(console, 'info').mockImplementation(() => undefined);

async function loadWith(flag: string | undefined) {
  vi.resetModules();
  if (flag !== undefined) vi.stubEnv('VITE_DEV_FAKE_SESSION', flag);
  return import('./dev-session');
}

describe('the development-only sample session', () => {
  it('is off when the variable is not set (the tests, and any build without it)', async () => {
    expect((await loadWith(undefined)).DEV_FAKE_SESSION).toBe(false);
  });

  it('is off with "false", which is how the real login is tried against the local API', async () => {
    expect((await loadWith('false')).DEV_FAKE_SESSION).toBe(false);
  });

  it('is on with "true" in development: an active sample user, and no call to the API', async () => {
    const { DEV_FAKE_SESSION } = await loadWith('true');
    const { fetchSession, logout } = await import('./api');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    expect(DEV_FAKE_SESSION).toBe(true);
    expect(await fetchSession()).toEqual({
      state: 'active',
      user: { id: 1, username: 'Ray', role: 'admin' },
    });

    await logout();
    expect(await fetchSession()).toEqual({ state: 'anonymous' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is off in a production build, whatever the variable says', async () => {
    vi.stubEnv('DEV', false);
    expect((await loadWith('true')).DEV_FAKE_SESSION).toBe(false);
  });
});
