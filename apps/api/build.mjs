import { cp, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await build({
  // Two bundles side by side: the server and the admin CLI (dist/cli.js).
  entryPoints: ['src/main.ts', 'src/cli.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node26',
  format: 'esm',
  sourcemap: true,
  // Fastify is CommonJS and needs require() inside the ESM bundle.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  logLevel: 'info',
});

// The bundle has no SQL files in it, so the migrations travel beside it (dist/migrations), where
// platform/db looks for them relative to the running file.
await rm('dist/migrations', { recursive: true, force: true });
await cp('src/platform/db/migrations', 'dist/migrations', { recursive: true });
