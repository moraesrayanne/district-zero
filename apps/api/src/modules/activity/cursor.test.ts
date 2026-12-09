import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor';

describe('the cursor', () => {
  it('decodes what it encodes', () => {
    const position = { at: 1_772_614_835_000, id: 42 };

    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it('is made of URL-safe characters only', () => {
    expect(encodeCursor({ at: 1_772_614_835_000, id: 42 })).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['text that is not a position', Buffer.from('hello', 'utf8').toString('base64url')],
    ['a negative number', Buffer.from('-1:5', 'utf8').toString('base64url')],
    ['a fraction', Buffer.from('1.5:5', 'utf8').toString('base64url')],
    ['an extra part', Buffer.from('1:5:7', 'utf8').toString('base64url')],
    [
      'a number too big to be safe',
      Buffer.from('99999999999999999:5', 'utf8').toString('base64url'),
    ],
    ['a number with a leading zero', Buffer.from('01:5', 'utf8').toString('base64url')],
    ['the standard base64 alphabet', `${Buffer.from('1:5', 'utf8').toString('base64')}==`],
    ['an empty string', ''],
  ])('refuses %s', (_name, cursor) => {
    expect(decodeCursor(cursor)).toBeUndefined();
  });
});
