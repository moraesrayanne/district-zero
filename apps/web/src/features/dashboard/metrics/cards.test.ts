import { describe, expect, it } from 'vitest';

import { makeMetricSample } from '@/test/msw';

import { cardStateOf, STALE_AFTER_MS } from './cards';

const NOW = Date.parse('2026-12-08T12:00:00.000Z');
const fresh = (overrides = {}) =>
  makeMetricSample({ at: new Date(NOW - 1000).toISOString(), ...overrides });

describe('cardStateOf', () => {
  it('is loading until the first read answers', () => {
    expect(cardStateOf('cpu', undefined, NOW)).toEqual({ kind: 'loading' });
  });

  it('has no update when the API has no recent sample', () => {
    expect(cardStateOf('cpu', null, NOW)).toEqual({ kind: 'stale' });
  });

  it('has no update when the sample is older than the limit', () => {
    const old = fresh({ at: new Date(NOW - STALE_AFTER_MS - 1).toISOString() });

    expect(cardStateOf('cpu', old, NOW)).toEqual({ kind: 'stale' });
  });

  it('shows the values of a running server', () => {
    expect(cardStateOf('cpu', fresh({ cpu: 37.4 }), NOW)).toMatchObject({
      kind: 'value',
      value: '37',
      unit: '%',
    });
    expect(cardStateOf('mem', fresh(), NOW)).toMatchObject({
      kind: 'value',
      value: '3 GB',
      unit: ' / 8 GB',
      caption: '38%',
    });
    const net = cardStateOf('net', fresh(), NOW);
    expect(net.kind === 'value' && net.caption).toMatch(/^↑.*\/s ↓.*\/s$/);
  });

  it('says the server is off for CPU, memory and network, but still shows the disk', () => {
    const stopped = fresh({ state: 'stopped', cpu: null, memUsed: null, netRx: null, netTx: null });

    expect(cardStateOf('cpu', stopped, NOW)).toEqual({ kind: 'off' });
    expect(cardStateOf('mem', stopped, NOW)).toEqual({ kind: 'off' });
    expect(cardStateOf('net', stopped, NOW)).toEqual({ kind: 'off' });
    expect(cardStateOf('disk', stopped, NOW)).toMatchObject({ kind: 'value', value: '40 GB' });
  });

  it('has no update when the controller does not answer', () => {
    const unavailable = fresh({ state: 'unavailable', cpu: null });

    expect(cardStateOf('cpu', unavailable, NOW)).toEqual({ kind: 'stale' });
  });

  it('never writes a number it does not have', () => {
    const partial = fresh({ cpu: null, netRx: null });

    expect(cardStateOf('cpu', partial, NOW)).toMatchObject({ value: '—', unit: '' });
    expect(cardStateOf('net', partial, NOW)).toMatchObject({ value: '—', caption: undefined });
    expect(cardStateOf('disk', fresh({ diskUsed: null }), NOW)).toEqual({ kind: 'stale' });
  });
});
