import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { gzipBytes, routeScriptFiles, type Manifest } from './bundle-size';

const DIST_DIR = join(import.meta.dirname, '..', 'dist');
const MANIFEST_PATH = join(DIST_DIR, '.vite', 'manifest.json');

// Gzipped JavaScript that opening "/" loads. Starting limit, to be tightened in E11-07.
const PANEL_BUDGET_BYTES = 150 * 1024;

describe('routeScriptFiles', () => {
  const manifest: Manifest = {
    'index.html': { file: 'assets/index.js', isEntry: true },
    '_shared.js': { file: 'assets/shared.js', imports: ['index.html'] },
    'src/routes/index.tsx?tsr-split=component': {
      file: 'assets/panel.js',
      src: 'src/routes/index.tsx?tsr-split=component',
      imports: ['_shared.js', 'index.html'],
    },
    'src/routes/mods.tsx?tsr-split=component': {
      file: 'assets/mods.js',
      src: 'src/routes/mods.tsx?tsr-split=component',
      imports: ['index.html'],
    },
  };

  it('lists the entry, the route chunk and what they import, but no other route', () => {
    expect(routeScriptFiles(manifest, 'src/routes/index.tsx').sort()).toEqual([
      'assets/index.js',
      'assets/panel.js',
      'assets/shared.js',
    ]);
  });

  it('fails when the route has no chunk', () => {
    expect(() => routeScriptFiles(manifest, 'src/routes/world.tsx')).toThrow(/world/);
  });
});

describe('Painel bundle budget', () => {
  it('exists (run `yarn build` first)', () => {
    expect(existsSync(MANIFEST_PATH)).toBe(true);
  });

  it('keeps the JavaScript of "/" under the limit', () => {
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest;
    const total = routeScriptFiles(manifest, 'src/routes/index.tsx')
      .map((file) => gzipBytes(readFileSync(join(DIST_DIR, file))))
      .reduce((sum, bytes) => sum + bytes, 0);

    expect(
      total,
      `The Painel loads ${(total / 1024).toFixed(1)} KB gzipped; the limit is ${PANEL_BUDGET_BYTES / 1024} KB`,
    ).toBeLessThanOrEqual(PANEL_BUDGET_BYTES);
  });
});
