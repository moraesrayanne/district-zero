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

  it('says what the denied person tried, and stays generic when the route is not known', () => {
    expect(
      describeActivity('auth.permission_denied', {
        method: 'POST',
        route: '/api/mods/:workshopId/remove',
      }),
    ).toEqual({ text: 'tentou remover um mod, e o perfil dele não permite', failed: true });
    expect(describeActivity('auth.permission_denied', { method: 'GET', route: '/x' }).text).toBe(
      'tentou uma ação que o perfil dele não permite',
    );
    expect(describeActivity('auth.permission_denied', { route: 'toString' }).text).toBe(
      'tentou uma ação que o perfil dele não permite',
    );
  });

  it('says which profile the account got, and stays generic for one it does not know', () => {
    expect(describeActivity('user.role_changed', { to: 'operator' }).text).toBe(
      'mudou o perfil de uma conta para Operador',
    );
    expect(describeActivity('user.role_changed', { to: 'admin' }).text).toBe(
      'mudou o perfil de uma conta para Administrador',
    );
    expect(describeActivity('user.role_changed', { to: 'x' }).text).toBe(
      'mudou o perfil de uma conta',
    );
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

  it('tells the manual backup from the request to the result', () => {
    expect(describeActivity('backup.requested', {})).toEqual({
      text: 'pediu um backup agora',
      kind: 'backup',
    });
    expect(describeActivity('backup.request_succeeded', {}).text).toBe(
      'teve o backup pedido concluído',
    );
    expect(describeActivity('backup.request_failed', { reason: 'restic_failed' })).toMatchObject({
      text: 'teve o backup pedido falhar',
      detail: 'o envio ao restic falhou',
      failed: true,
    });
    expect(describeActivity('backup.request_expired', {})).toMatchObject({ failed: true });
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
      kind: 'world',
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

  describe('the automatic shutdown', () => {
    const system = { kind: 'system' } as const;
    const user = { kind: 'user' } as const;

    it('says the stop of the Sistema is by inactivity, and the stop of a person is not', () => {
      expect(describeActivity('server.stop', { result: 'succeeded' }, system)).toEqual({
        text: 'desligou o servidor por inatividade',
        kind: 'power',
      });
      expect(describeActivity('server.stop', { result: 'succeeded' }, user).text).toBe(
        'desligou o servidor',
      );
      expect(describeActivity('server.stop', { result: 'succeeded' }).text).toBe(
        'desligou o servidor',
      );
    });

    it('says the stop by inactivity failed, with the reason of the failure', () => {
      expect(
        describeActivity(
          'server.stop',
          { result: 'failed', errorCode: 'STOP_WAIT_EXCEEDED' },
          system,
        ),
      ).toEqual({
        text: 'não conseguiu desligar o servidor por inatividade',
        kind: 'power',
        failed: true,
        detail: 'O servidor não parou a tempo.',
      });
    });

    it('does not change the other actions of the Sistema', () => {
      expect(describeActivity('server.start', { result: 'succeeded' }, system).text).toBe(
        'ligou o servidor',
      );
    });

    it.each<[Record<string, unknown>, string]>([
      [
        { enabled: true, minutes: 30, previousEnabled: false, previousMinutes: 30 },
        'ativou o desligamento automático (30 min)',
      ],
      [
        { enabled: true, minutes: 45, previousEnabled: false, previousMinutes: 30 },
        'ativou o desligamento automático (45 min)',
      ],
      [
        { enabled: false, minutes: 30, previousEnabled: true, previousMinutes: 30 },
        'desativou o desligamento automático',
      ],
      [
        { enabled: true, minutes: 45, previousEnabled: true, previousMinutes: 30 },
        'mudou o desligamento automático de 30 para 45 min',
      ],
      [{ enabled: true, minutes: 45 }, 'mudou o desligamento automático'],
      [{}, 'mudou o desligamento automático'],
    ])('writes the change of the settings (%j)', (details, text) => {
      expect(describeActivity('autoshutdown.changed', details)).toEqual({ text, kind: 'power' });
    });

    it.each<[string, string]>([
      [
        'players_unknown',
        'não conseguiu confirmar se há jogadores; desligamento automático em espera',
      ],
      ['server_problem', 'viu o servidor com problema; desligamento automático em espera'],
      [
        'controller_unreachable',
        'ficou sem contato com o servidor; desligamento automático em espera',
      ],
      ['writes_blocked', 'viu as gravações bloqueadas; desligamento automático em espera'],
      ['operation_running', 'viu uma operação em andamento; desligamento automático em espera'],
      ['backup_running', 'viu um backup em andamento; desligamento automático em espera'],
      ['backup_window', 'entrou na janela do backup; desligamento automático em espera'],
    ])('says why it waits: %s', (reason, text) => {
      expect(describeActivity('autoshutdown.suspended', { reason })).toEqual({
        text,
        kind: 'power',
      });
    });

    it('waits with a plain sentence for a reason this front does not know', () => {
      expect(describeActivity('autoshutdown.suspended', { reason: 'future' }).text).toBe(
        'colocou o desligamento automático em espera',
      );
      expect(describeActivity('autoshutdown.suspended', { reason: 'toString' }).text).toBe(
        'colocou o desligamento automático em espera',
      );
    });

    it('says it went back to counting', () => {
      expect(describeActivity('autoshutdown.resumed', { from: 'backup_window' }).text).toBe(
        'voltou a contar o desligamento automático',
      );
    });
  });
});

describe('describeActivity: the options of the Mundo', () => {
  const settings = [
    { key: 'Zombies', name: 'População de zumbis', before: 'Normal', after: 'Baixa' },
    { key: 'NightLength', name: 'Duração da noite', before: 'Normal', after: 'Longa' },
    { key: 'Helicopter', name: 'Frequência do helicóptero', before: 'Rara', after: 'Frequente' },
  ];

  it('says "alterou 3 opções do Mundo", with each option before and after', () => {
    expect(
      describeActivity('changes.created', { type: 'sandbox.set', count: 3, settings }),
    ).toEqual({
      text: 'alterou 3 opções do Mundo',
      kind: 'world',
      options: [
        { name: 'População de zumbis', before: 'Normal', after: 'Baixa' },
        { name: 'Duração da noite', before: 'Normal', after: 'Longa' },
        { name: 'Frequência do helicóptero', before: 'Rara', after: 'Frequente' },
      ],
    });
  });

  it('shows 15 options and says how many more there are', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({
      key: `K${index}`,
      name: `Opção ${index}`,
      before: 'a',
      after: 'b',
    }));
    const { options, more, text } = describeActivity('changes.created', {
      type: 'sandbox.set',
      count: 30,
      settings: many,
    });

    expect(text).toBe('alterou 30 opções do Mundo');
    expect(options).toHaveLength(15);
    expect(more).toBe(15);
  });

  it('keeps the mods on their own line and the kind "mod"', () => {
    expect(describeActivity('changes.created', { type: 'mod.install', title: 'Example' })).toEqual({
      text: 'deixou uma mudança pendente: Example',
      kind: 'mod',
    });
  });

  it('lists the options an application wrote, the kind following what it applied', () => {
    expect(describeActivity('changes.applied', { settings, mods: [] })).toMatchObject({
      text: 'aplicou as mudanças pendentes',
      kind: 'world',
    });
    expect(
      describeActivity('changes.applied', { settings, mods: [{ type: 'mod.install' }] }),
    ).toMatchObject({
      kind: 'mod',
    });
    expect(describeActivity('changes.applied', {})).toEqual({
      text: 'aplicou as mudanças pendentes',
      kind: 'mod',
    });
  });

  it('names the options of a discard, a replacement, an undo and an outside edit', () => {
    expect(
      describeActivity('changes.discarded', {
        count: 2,
        changes: [
          { type: 'sandbox.set', title: 'Duração da noite' },
          { type: 'sandbox.set', title: 'População de zumbis' },
        ],
      }),
    ).toEqual({
      text: 'descartou 2 mudanças pendentes',
      kind: 'world',
      options: [{ name: 'Duração da noite' }, { name: 'População de zumbis' }],
    });
    expect(
      describeActivity('changes.replaced', {
        replaced: { type: 'sandbox.set', title: 'Duração da noite' },
      }),
    ).toEqual({
      text: 'substituiu uma mudança pendente de outra pessoa em Duração da noite',
      kind: 'world',
    });
    expect(
      describeActivity('changes.undone', {
        keys: ['Zombies'],
        settings: [{ key: 'Zombies', name: 'População de zumbis' }],
      }),
    ).toMatchObject({ kind: 'world', options: [{ name: 'População de zumbis' }] });
    expect(
      describeActivity('changes.outside_edit', { keys: ['Zombies', 'NightLength'] }),
    ).toMatchObject({ kind: 'world', options: [{ name: 'Zombies' }, { name: 'NightLength' }] });
  });

  it('ignores a list that is not one, never writing undefined', () => {
    const { text, options } = describeActivity('changes.created', {
      type: 'sandbox.set',
      settings: 'x',
    });

    expect(options).toBeUndefined();
    expect(text).not.toMatch(/undefined|null/);
  });
});
