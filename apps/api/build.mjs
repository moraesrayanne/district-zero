// Bundles the API into a single ESM file (dist/main.js) for the production image.
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node26",
  format: "esm",
  sourcemap: true,
  // Native modules (SQLite, argon2) go here: they stay out of the bundle and are
  // installed in the image instead.
  external: [],
  // Fastify and its plugins are CommonJS: give them a require() inside the ESM bundle.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  logLevel: "info",
});
