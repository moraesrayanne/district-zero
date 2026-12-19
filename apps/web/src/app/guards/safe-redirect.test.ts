import { describe, expect, it } from 'vitest';

import { safeRedirect } from './safe-redirect';

describe('safeRedirect', () => {
  it.each(['/', '/mods', '/mods?tab=installed#top', '/first-access/password'])(
    'keeps the internal path %s',
    (path) => {
      expect(safeRedirect(path)).toBe(path);
    },
  );

  it.each([
    '//site.com',
    '//site.com/mods',
    '/\\site.com',
    'https://site.com',
    'http://site.com/mods',
    'javascript:alert(1)',
    'mods',
    '',
    '/mods\n/x',
    '/\t/site.com',
  ])('drops %j', (value) => {
    expect(safeRedirect(value)).toBeUndefined();
  });

  it.each([undefined, null, 42, {}, ['/mods']])('drops the non-string %j', (value) => {
    expect(safeRedirect(value)).toBeUndefined();
  });
});
