import type { SessionSource } from './session';

// Provisional: there is no login before E3, so the session always exists. E3-10 deletes this file
// and wires the real session query (and POST /api/auth/logout) in app/router.tsx.
export const sessionStub: SessionSource = {
  get: () => Promise.resolve({ username: 'admin' }),
  signOut: () => Promise.resolve(),
};
