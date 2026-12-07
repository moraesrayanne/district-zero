import { defineConfig } from 'vitest/config';

// Runs only against the built `dist/`, so it stays out of the regular `yarn test`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/dist.test.ts'],
  },
});
