import { describe, expect, it } from 'vitest';
import { trustFirstHop } from './trust-proxy';

describe('trustFirstHop', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.18.0.2',
    '192.168.1.5',
    '::1',
    'fd12::1',
    '::ffff:172.18.0.2',
  ])('trusts the first hop at %s', (address) => {
    expect(trustFirstHop(address, 0)).toBe(true);
  });

  it.each([
    '203.0.113.7',
    '172.32.0.1',
    '8.8.8.8',
    '2001:db8::1',
    '::ffff:203.0.113.7',
    'not-an-ip',
  ])('does not trust a first hop at %s', (address) => {
    expect(trustFirstHop(address, 0)).toBe(false);
  });

  it('never trusts a second hop, even from a private address', () => {
    expect(trustFirstHop('10.0.0.9', 1)).toBe(false);
  });
});
