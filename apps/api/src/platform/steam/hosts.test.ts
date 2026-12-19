import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { PREVIEW_HOSTS, safePreviewUrl } from './hosts';

describe('PREVIEW_HOSTS', () => {
  it('is what the CSP of the Caddy lets the page load as an image, so a preview never gets blocked', () => {
    const caddyfile = readFileSync(
      new URL('../../../../../deploy/Caddyfile', import.meta.url),
      'utf8',
    );
    const imgSrc = /img-src ([^;"]+)/.exec(caddyfile)?.[1]?.split(' ');

    expect(imgSrc).toBeDefined();
    expect(imgSrc?.filter((source) => source.startsWith('https://')).sort()).toEqual(
      PREVIEW_HOSTS.map((host) => `https://${host}`).sort(),
    );
  });
});

describe('safePreviewUrl', () => {
  it.each(PREVIEW_HOSTS)('keeps an https address on %s', (host) => {
    expect(safePreviewUrl(`https://${host}/a.png`)).toBe(`https://${host}/a.png`);
  });

  it.each([
    undefined,
    '',
    'http://images.steamusercontent.com/a.png',
    'https://example.com/a.png',
    'not a url',
  ])('drops %s', (value) => {
    expect(safePreviewUrl(value)).toBeNull();
  });
});
