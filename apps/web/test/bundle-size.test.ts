import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { gzipBytes, routeScriptFiles, type Manifest } from './bundle-size';

const DIST_DIR = join(import.meta.dirname, '..', 'dist');
const MANIFEST_PATH = join(DIST_DIR, '.vite', 'manifest.json');

// Gzipped JavaScript that opening "/" loads: the entry, the route chunk and the page of the Painel
// (measured at 217.1 KB on 2026-12-15, after the alerts and the start failure summary; it was 203.9
// KB on 2026-12-08). The limit stays tight on purpose: it grows only by an explicit decision, so
// change the number in the same PR as whatever made it grow, and say why.
const PANEL_BUDGET_BYTES = 225 * 1024;
const PANEL_PAGE = 'src/features/dashboard/components/DashboardPage.tsx';

describe('routeScriptFiles', () => {
  const manifest: Manifest = {
    'index.html': { file: 'assets/index.js', isEntry: true },
    '_shared.js': { file: 'assets/shared.js', imports: ['index.html'] },
    'src/routes/index.tsx?tsr-split=component': {
      file: 'assets/panel.js',
      src: 'src/routes/index.tsx?tsr-split=component',
      imports: ['_shared.js', 'index.html'],
    },
    'src/features/dashboard/components/DashboardPage.tsx': {
      file: 'assets/page.js',
      src: 'src/features/dashboard/components/DashboardPage.tsx',
      imports: ['index.html', '_page-shared.js'],
    },
    '_page-shared.js': { file: 'assets/page-shared.js', imports: ['index.html'] },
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

  it('adds the page the route shows, with what it imports', () => {
    expect(
      routeScriptFiles(manifest, 'src/routes/index.tsx', [
        'src/features/dashboard/components/DashboardPage.tsx',
      ]).sort(),
    ).toEqual([
      'assets/index.js',
      'assets/page-shared.js',
      'assets/page.js',
      'assets/panel.js',
      'assets/shared.js',
    ]);
  });

  it('fails when the page has no chunk', () => {
    expect(() => routeScriptFiles(manifest, 'src/routes/index.tsx', ['src/nope.tsx'])).toThrow(
      /nope/,
    );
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
    const total = routeScriptFiles(manifest, 'src/routes/index.tsx', [PANEL_PAGE])
      .map((file) => gzipBytes(readFileSync(join(DIST_DIR, file))))
      .reduce((sum, bytes) => sum + bytes, 0);

    expect(
      total,
      `The Painel loads ${(total / 1024).toFixed(1)} KB gzipped; the limit is ${PANEL_BUDGET_BYTES / 1024} KB`,
    ).toBeLessThanOrEqual(PANEL_BUDGET_BYTES);
  });
});
