import type { SessionState } from '@dz/shared';

// The router context carries this. The real source reads the session query (features/auth); a
// test can hand over any other.
export interface SessionSource {
  get(): Promise<SessionState>;
}
