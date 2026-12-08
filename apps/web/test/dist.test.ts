import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIST_DIR = join(import.meta.dirname, '..', 'dist');

// Strings that look like addresses but never become a request. Each one needs its reason.
const ALLOWED_URLS: { prefix: string; reason: string; exact?: boolean }[] = [
  { prefix: 'http://www.w3.org/', reason: 'XML/SVG/MathML namespace names used by React DOM' },
  {
    prefix: 'https://react.dev/errors',
    reason: 'production React error message text, never fetched',
  },
  { prefix: 'https://react.dev/link/', reason: 'documentation links inside React warning text' },
  {
    prefix: 'http://json-schema.org/',
    reason: 'JSON Schema draft identifiers bundled with zod, never fetched',
  },
  {
    prefix: 'https://json-schema.org/',
    reason: 'JSON Schema draft identifiers bundled with zod, never fetched',
  },
  {
    prefix: 'http://[${',
    reason: 'zod builds a URL from an IPv6 string only to check its format, never fetched',
  },
  {
    prefix: '//i.test(',
    reason: 'tail of a regex literal that matches "https://" in zod URL checks, not an address',
  },
  {
    prefix: 'http://localhost',
    exact: true,
    reason: 'dummy base the router gives new URL() to parse relative paths, never fetched',
  },
];

const ADDRESS =
  /https?:\/\/[^\s"'`)<>\\]+|(?<![:\w/])\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s"'`)<>\\]*/gi;

function findExternalUrls(content: string): string[] {
  return (content.match(ADDRESS) ?? []).filter(
    (url) =>
      !ALLOWED_URLS.some((allowed) =>
        allowed.exact ? url === allowed.prefix : url.startsWith(allowed.prefix),
      ),
  );
}

// Text that only the gallery (src/app/dev/UiGallery.tsx) has.
const GALLERY_MARKER = 'Página só de desenvolvimento';

// Text that only the dev scenario picker of the Painel (src/features/dashboard/dev) has: its
// heading, and a line of the sample failure log that no other file mentions.
const SCENARIO_MARKERS = ['Cenário de desenvolvimento', 'requires "damnlib"'];

// A name only the sample server of the Painel has: the mock is on by default, so it ships.
const SAMPLE_DATA_MARKER = "'69 Ford Mustang";

// Text of the screens outside the first version (Mods, Mundo, Atividade, Conta, Backups and Log):
// the screens and their sample data must not ship while VITE_SAMPLE_SCREENS is off (the
// production build).
const GATED_SCREEN_MARKERS = [
  'Item Condition Overlay',
  'Skill Recovery Journal',
  'Instalar por ID',
  'Multiplicador de sorteios de loot',
  'Só alteradas do padrão',
  'Quando alguém ligar o servidor, instalar um mod',
  'Safari no iPhone',
  'Encerrar as outras',
  'Restaurar um backup e criar backups manuais',
  'a leitura continua por trás',
  'IS_Main.lua',
];

// The notice the development-only sample session prints (src/features/auth/dev-session.ts): if it
// is in the bundle, so is the code that signs the person in without the API.
const DEV_SESSION_MARKER = 'Sample session on';

// What MSW leaves in a bundle (or in public/) when a test file leaks into production code.
const MSW_MARKER = /@mswjs|setupServer|mockServiceWorker/;

function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

describe('address scanner', () => {
  it('flags external fonts and CDN addresses', () => {
    const css = '@import url(https://fonts.googleapis.com/css2?family=Inter);';
    const html = '<script src="//cdn.example.com/lib.js"></script>';

    expect(findExternalUrls(css)).toEqual(['https://fonts.googleapis.com/css2?family=Inter']);
    expect(findExternalUrls(html)).toEqual(['//cdn.example.com/lib.js']);
  });

  it('accepts the allowed strings and relative paths', () => {
    const js = 'createElementNS("http://www.w3.org/2000/svg","svg");fetch("/api/health")';

    expect(findExternalUrls(js)).toEqual([]);
  });
});

describe('production build', () => {
  const files = existsSync(DIST_DIR) ? filesIn(DIST_DIR) : [];

  it('exists (run `yarn build` first)', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it('points to no address outside the dashboard', () => {
    const offenders = files
      .filter((path) => ['.html', '.js', '.css'].includes(extname(path)))
      .flatMap((path) =>
        findExternalUrls(readFileSync(path, 'utf8')).map(
          (url) => `${relative(DIST_DIR, path)}: ${url}`,
        ),
      );

    expect(offenders).toEqual([]);
  });

  it('does not contain the development-only UI gallery', () => {
    const offenders = files
      .filter((path) => ['.html', '.js', '.css'].includes(extname(path)))
      .filter((path) => readFileSync(path, 'utf8').includes(GALLERY_MARKER))
      .map((path) => relative(DIST_DIR, path));

    expect(offenders).toEqual([]);
  });

  it('does not contain the development-only scenario picker of the Painel', () => {
    const offenders = files
      .filter((path) => ['.html', '.js', '.css'].includes(extname(path)))
      .filter((path) => {
        const content = readFileSync(path, 'utf8');
        return SCENARIO_MARKERS.some((marker) => content.includes(marker));
      })
      .map((path) => relative(DIST_DIR, path));

    expect(offenders).toEqual([]);
  });

  it('does not contain the screens outside the first version or their sample data', () => {
    const offenders = files
      .filter((path) => ['.html', '.js', '.css'].includes(extname(path)))
      .flatMap((path) => {
        const content = readFileSync(path, 'utf8');
        return GATED_SCREEN_MARKERS.filter((marker) => content.includes(marker)).map(
          (marker) => `${relative(DIST_DIR, path)}: ${marker}`,
        );
      });

    expect(offenders).toEqual([]);
  });

  it('ships the sample data of the Painel, which is the default until the API is connected', () => {
    const shipped = files
      .filter((path) => extname(path) === '.js')
      .some((path) => readFileSync(path, 'utf8').includes(SAMPLE_DATA_MARKER));

    expect(shipped).toBe(true);
  });

  it('does not contain the development-only sample session', () => {
    const offenders = files
      .filter((path) => ['.html', '.js'].includes(extname(path)))
      .filter((path) => readFileSync(path, 'utf8').includes(DEV_SESSION_MARKER))
      .map((path) => relative(DIST_DIR, path));

    expect(offenders).toEqual([]);
  });

  it('does not contain MSW or its service worker', () => {
    const offenders = files
      .filter(
        (path) =>
          MSW_MARKER.test(path) ||
          (['.html', '.js'].includes(extname(path)) && MSW_MARKER.test(readFileSync(path, 'utf8'))),
      )
      .map((path) => relative(DIST_DIR, path));

    expect(offenders).toEqual([]);
  });

  it('serves Geist and Geist Mono from the build', () => {
    const fonts = files.filter((path) => extname(path) === '.woff2').map((path) => path);

    expect(fonts.some((path) => /geist-latin-wght/i.test(path))).toBe(true);
    expect(fonts.some((path) => /geist-mono-latin-wght/i.test(path))).toBe(true);
  });
});
