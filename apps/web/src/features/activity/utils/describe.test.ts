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

  it('says which mod was removed and how many others depended on it', () => {
    expect(describeActivity('mod.remove', { title: 'Example Library', dependents: [] })).toEqual({
      text: 'removeu o mod Example Library',
      detail: undefined,
      kind: 'mod',
    });
    expect(describeActivity('mod.remove', { title: 'X', dependents: [{}] }).detail).toBe(
      'outro mod dependia dele',
    );
    expect(describeActivity('mod.remove', { title: 'X', dependents: [{}, {}] }).detail).toBe(
      '2 outros mods dependiam dele',
    );
    expect(describeActivity('mod.remove', {}).text).toBe('removeu um mod');
  });

  it('says the backup failed, with the reason when it is known', () => {
    expect(
      describeActivity('backup.failed', { reason: 'restic_failed', key: 'run:x' }),
    ).toMatchObject({
      text: 'não conseguiu fazer o backup diário',
      detail: 'o envio ao restic falhou',
      kind: 'backup',
      failed: true,
    });
    expect(describeActivity('backup.failed', { reason: 'missed' }).text).toBe(
      'não fez o backup diário',
    );
    expect(describeActivity('backup.failed', {})).toMatchObject({ detail: undefined });
  });

  it('says who marked the failure of the backup as seen', () => {
    expect(
      describeActivity('alert.acknowledged', { alertId: 'run:x', kind: 'backup.failed' }),
    ).toMatchObject({ text: 'marcou a falha do backup como vista', kind: 'backup' });
    expect(describeActivity('alert.acknowledged', {}).text).toBe('marcou um alerta como visto');
  });

  it('says which mods did not load, and falls back when the list is missing', () => {
    expect(describeActivity('mod.load_failed', { modIds: ['ModA', 'ModB'] })).toMatchObject({
      text: 'não carregaram ao ligar o servidor: ModA, ModB',
      kind: 'mod',
      failed: true,
    });
    expect(describeActivity('mod.load_failed', {}).text).toBe(
      'um mod novo não carregou ao ligar o servidor',
    );
  });

  it('describes the pending changes that were left and the ones that were applied', () => {
    expect(describeActivity('changes.created', { title: 'Example Mod' })).toEqual({
      text: 'deixou uma mudança pendente: Example Mod',
      kind: 'mod',
    });
    expect(describeActivity('changes.created', { title: 7 }).text).toBe(
      'deixou uma mudança pendente',
    );
    expect(describeActivity('changes.discarded', { count: 1 }).text).toBe(
      'descartou uma mudança pendente',
    );
    expect(describeActivity('changes.discarded', { count: 3 }).text).toBe(
      'descartou 3 mudanças pendentes',
    );
    expect(describeActivity('changes.replaced', {})).toEqual({
      text: 'substituiu uma mudança pendente de outra pessoa',
      kind: 'mod',
    });
    expect(
      describeActivity('changes.undone', { keys: ['Mods', 'Map'], externalEdit: true }),
    ).toEqual({
      text: 'desfez as últimas mudanças do servidor',
      kind: 'mod',
      detail: 'Linhas restauradas: Mods, Map. O arquivo tinha sido editado fora do painel.',
    });
    expect(describeActivity('changes.undone', {})).toEqual({
      text: 'desfez as últimas mudanças do servidor',
      kind: 'mod',
    });
    expect(describeActivity('changes.applied', {})).toEqual({
      text: 'aplicou as mudanças pendentes',
      kind: 'mod',
    });
    expect(describeActivity('changes.outside_edit', {})).toEqual({
      text: 'viu o arquivo de opções do mundo ser editado fora do painel',
      kind: 'mod',
    });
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

  it('writes the changes of the account, and how many sessions ended', () => {
    expect(describeActivity('auth.password_changed', { sessionsEnded: 2 }).text).toBe(
      'trocou a senha',
    );
    expect(describeActivity('auth.totp_changed', {}).text).toBe('trocou o aplicativo autenticador');
    expect(describeActivity('auth.sessions_revoked', { count: 1 }).text).toBe(
      'encerrou 1 outra sessão',
    );
    expect(describeActivity('auth.sessions_revoked', { count: 3 }).text).toBe(
      'encerrou 3 outras sessões',
    );
    expect(describeActivity('auth.sessions_revoked', { count: 'x' }).text).toBe(
      'encerrou as outras sessões',
    );
  });

  it('gives the time the account is locked until, in the time of Brasília', () => {
    expect(describeActivity('auth.locked', { until: '2026-12-05T23:30:00.000Z' }).detail).toBe(
      'Bloqueada até 20:30.',
    );
    expect(describeActivity('auth.locked', { until: 'not a date' })).not.toHaveProperty('detail');
  });
});
