import { describe, expect, it } from 'vitest';

import { parseWorkshopIdInput } from './workshop-id';

describe('parseWorkshopIdInput', () => {
  it.each([
    ['1000000001', '1000000001'],
    ['  1000000001  ', '1000000001'],
    ['https://steamcommunity.com/sharedfiles/filedetails/?id=1000000002', '1000000002'],
    [
      'https://steamcommunity.com/sharedfiles/filedetails/?id=1000000002&searchtext=abc',
      '1000000002',
    ],
    ['https://www.steamcommunity.com/sharedfiles/filedetails?id=7', '7'],
  ])('reads the ID of %s', (text, expected) => {
    expect(parseWorkshopIdInput(text)).toBe(expected);
  });

  it.each([
    'https://steamcommunity.com/sharedfiles/filedetails/',
    'https://steamcommunity.com/sharedfiles/filedetails/?id=abc',
    'https://steamcommunity.com/sharedfiles/filedetails/?id=',
    'https://example.com/sharedfiles/filedetails/?id=1000000002',
    'https://steamcommunity.com/profiles/1?id=1000000002',
    'javascript:alert(1)',
    'ftp://steamcommunity.com/sharedfiles/filedetails/?id=1',
    '1000000001; drop',
    '123456789012345678901',
    'Example Library',
    '',
  ])('refuses %j', (text) => {
    expect(parseWorkshopIdInput(text)).toBeNull();
  });
});
