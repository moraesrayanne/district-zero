import { createMemoryHistory } from '@tanstack/react-router';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { createQueryClient } from '@/app/query-client';
import { createSessionSource } from '@/features/auth';
import { axe } from '@/test/axe';
import { installMatchMedia } from '@/test/match-media';
import { authState } from '@/test/msw';
import { renderApp } from '@/test/render-app';

import { createAppRouter } from './router';

type SessionState = Parameters<typeof authState.set>[0];

interface RouteCase {
  // The route as the router names it (a route not listed here fails the coverage test below).
  route: string;
  // An address that opens it, and the state of the session that gets there.
  url: string;
  session: SessionState;
}

const SIGNED_IN: SessionState = {
  state: 'active',
  user: { id: 1, username: 'teste', role: 'admin' },
};

const ROUTES: RouteCase[] = [
  { route: '/', url: '/', session: SIGNED_IN },
  { route: '/mods', url: '/mods', session: SIGNED_IN },
  { route: '/world', url: '/world', session: SIGNED_IN },
  { route: '/activity', url: '/activity', session: SIGNED_IN },
  { route: '/backups', url: '/backups', session: SIGNED_IN },
  { route: '/log', url: '/log', session: SIGNED_IN },
  { route: '/players/history', url: '/players/history', session: SIGNED_IN },
  { route: '/account', url: '/account', session: SIGNED_IN },
  { route: '/dev/ui', url: '/dev/ui', session: SIGNED_IN },
  { route: '/login', url: '/login', session: { state: 'anonymous' } },
  { route: '/login/2fa', url: '/login/2fa', session: { state: 'totp_required' } },
  {
    route: '/first-access/$step',
    url: '/first-access/password',
    session: { state: 'first_access', step: 'password' },
  },
];

afterEach(() => {
  cleanup();
});

describe('accessibility of every route (WCAG 2.x A and AA, as far as jsdom can check)', () => {
  it('covers every route of the router, so a new route cannot skip the check', () => {
    const queryClient = createQueryClient();
    const router = createAppRouter(
      createMemoryHistory({ initialEntries: ['/'] }),
      createSessionSource(queryClient),
    );

    expect(Object.keys(router.routesByPath).sort()).toEqual(
      ROUTES.map(({ route }) => route).sort(),
    );
  });

  describe.each([
    ['a computer', 1280],
    ['a phone', 390],
  ])('on %s', (_name, width) => {
    it.each(ROUTES)('has no violation on $route', async ({ url, session }) => {
      installMatchMedia(width);
      authState.set(session);

      const { container } = await renderApp(url);

      expect(await screen.findAllByRole('heading', { level: 1 })).not.toHaveLength(0);
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});
