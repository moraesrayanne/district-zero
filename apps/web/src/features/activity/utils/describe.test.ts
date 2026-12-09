import { ACTIVITY_ACTIONS } from '@dz/shared';
import { describe, expect, it } from 'vitest';

import { describeActivity } from './describe';

describe('describeActivity', () => {
  it.each(ACTIVITY_ACTIONS)('has a sentence for %s, with no details at all', (action) => {
    const { text } = describeActivity(action, {});

    expect(text).not.toBe('');
    expect(text).not.toMatch(/undefined|null|\[object/);
  });

  it('says a generic sentence for a type this front does not know', () => {
    expect(describeActivity('future.thing', { anything: 1 })).toEqual({ text: 'fez uma ação' });
  });

  it('does not take "toString" or "constructor" for a type', () => {
    expect(describeActivity('toString', {}).text).toBe('fez uma ação');
    expect(describeActivity('constructor', {}).text).toBe('fez uma ação');
  });

  it('writes the name of the mod, or says "um mod" when it is not there', () => {
    expect(describeActivity('mod.install', { name: 'Example Mod' })).toMatchObject({
      text: 'instalou o mod Example Mod',
      kind: 'mod',
    });
    expect(describeActivity('mod.install', { name: 42 }).text).toBe('instalou um mod');
  });

  it('tells a power action that worked from one that failed, with the reason when it is known', () => {
    expect(describeActivity('server.start', { result: 'succeeded' })).toEqual({
      text: 'ligou o servidor',
      kind: 'power',
    });
    expect(
      describeActivity('server.stop', { result: 'failed', errorCode: 'CONTROLLER_UNAVAILABLE' }),
    ).toMatchObject({
      text: 'não conseguiu desligar o servidor',
      failed: true,
      detail: expect.stringContaining('servidor do jogo') as string,
    });
    expect(
      describeActivity('server.restart', { result: 'failed', errorCode: 'toString' }),
    ).not.toHaveProperty('detail');
  });

  it('tells which login attempt went wrong', () => {
    expect(describeActivity('auth.login_failed', { reason: 'password' }).text).toBe(
      'errou a senha',
    );
    expect(describeActivity('auth.login_failed', { reason: 'code' }).text).toBe(
      'errou o código de verificação',
    );
    expect(describeActivity('auth.login_failed', {})).toMatchObject({ failed: true });
  });

  it('gives the time the account is locked until, in the time of Brasília', () => {
    expect(describeActivity('auth.locked', { until: '2026-12-05T23:30:00.000Z' }).detail).toBe(
      'Bloqueada até 20:30.',
    );
    expect(describeActivity('auth.locked', { until: 'not a date' })).not.toHaveProperty('detail');
  });
});
