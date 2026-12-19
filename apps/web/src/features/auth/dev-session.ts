import type { SessionState } from '@dz/shared';

// Development only. `yarn dev` runs without the API, so the real session would always be
// "anonymous" and the Painel (which shows sample data) could not be opened. With
// VITE_DEV_FAKE_SESSION=true (the default in .env.development) the session source answers with
// an active sample user and never calls /api/auth/*. Set it to false to try the real login
// against a local API. The production build drops all of this: `import.meta.env.DEV` is false
// there, so nothing below is reachable (test/dist.test.ts checks it).
export const DEV_FAKE_SESSION =
  import.meta.env.DEV && import.meta.env.VITE_DEV_FAKE_SESSION === 'true';

if (DEV_FAKE_SESSION) {
  console.info('[dev] Sample session on: signed in as a sample user, the API is not called.');
}

// Signing out ends the sample session until the page is reloaded, so the login screens can be
// seen without an API.
let signedOut = false;

export function readDevSession(): SessionState {
  if (signedOut) return { state: 'anonymous' };
  return { state: 'active', user: { id: 1, username: 'Ray', role: 'admin' } };
}

export function endDevSession() {
  signedOut = true;
}
