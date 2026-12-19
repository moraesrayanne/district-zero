import { defineConfig } from 'vitest/config';

// Outside the workspaces and outside `yarn test`: it needs the compose running (`yarn test:caddy`).
export default defineConfig({
  root: import.meta.dirname,
  test: {
    environment: 'node',
    include: ['*.test.ts'],
    // The event stream test waits for two heartbeats, 15 s apart.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
