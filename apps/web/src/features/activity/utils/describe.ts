import type { ActivityAction } from '@dz/shared';

import { ERROR_MESSAGES, type ApiErrorCode } from '@/shared/api/errors';
import { formatTime } from '@/shared/utils/datetime';

import type { ActivityKind } from '../types';

export interface ActivityDescription {
  // What happened, to read after the name of the author: "ligou o servidor".
  text: string;
  detail?: string;
  kind?: ActivityKind;
  // The mark of the avatar turns red.
  failed?: boolean;
}

type Details = Readonly<Record<string, unknown>>;

const text = (details: Details, key: string): string | undefined => {
  const value = details[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

const list = (details: Details, key: string): string[] => {
  const value = details[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item !== '');
};

const BACKUP_REASONS: Readonly<Record<string, string>> = {
  lock_timeout: 'o dashboard ficou com a trava durante toda a espera',
  db_copy_failed: 'a cópia do banco do dashboard falhou',
  restic_failed: 'o envio ao restic falhou',
  restic_incomplete: 'o restic não conseguiu ler alguns arquivos',
  interrupted: 'a execução foi interrompida no meio',
  invalid_result: 'o arquivo de resultado não pôde ser lido',
  unknown: 'o script parou por outro motivo',
  missed: 'nenhum backup começou na janela das 03:00',
};

function sessionsRevoked(details: Details): ActivityDescription {
  const count = details.count;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
    return { text: 'encerrou as outras sessões' };
  }
  return { text: count === 1 ? 'encerrou 1 outra sessão' : `encerrou ${count} outras sessões` };
}

// Why an operation of the executor ended without working, for the codes that are not API errors.
const OPERATION_REASONS: Readonly<Record<string, string>> = {
  CHANGED_OUTSIDE: 'O servidor foi alterado fora do Painel durante a operação.',
  STOP_WAIT_EXCEEDED: 'O servidor não parou a tempo.',
  START_WAIT_EXCEEDED: 'O servidor não terminou de ligar a tempo.',
};

function reasonOf(code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  if (Object.hasOwn(OPERATION_REASONS, code)) return OPERATION_REASONS[code];
  if (Object.hasOwn(ERROR_MESSAGES, code)) return ERROR_MESSAGES[code as ApiErrorCode];
  return undefined;
}

// A power action records whether it worked; a failure carries the code of the error.
function power(done: string, failedText: string) {
  return (details: Details): ActivityDescription => {
    if (text(details, 'result') !== 'failed') return { text: done, kind: 'power' };
    const detail = reasonOf(text(details, 'errorCode'));
    return { text: failedText, kind: 'power', failed: true, ...(detail && { detail }) };
  };
}

function loginFailure(details: Details): string {
  const reason = text(details, 'reason');
  if (reason === 'password') return 'errou a senha';
  if (reason === 'code') return 'errou o código de verificação';
  return 'não conseguiu entrar';
}

// A new type in @dz/shared without a sentence here fails the typecheck.
const DESCRIBERS: Record<ActivityAction, (details: Details) => ActivityDescription> = {
  'auth.login': () => ({ text: 'entrou no painel' }),
  'auth.login_failed': (details) => ({ text: loginFailure(details), failed: true }),
  'auth.password_confirm_failed': () => ({
    text: 'errou a senha ao confirmar uma ação',
    failed: true,
  }),
  'auth.locked': (details) => {
    const until = text(details, 'until');
    const time = until === undefined ? '—' : formatTime(until);
    return {
      text: 'teve a conta bloqueada por tentativas erradas',
      failed: true,
      ...(time !== '—' && { detail: `Bloqueada até ${time}.` }),
    };
  },
  'auth.logout': () => ({ text: 'saiu do painel' }),
  'auth.first_access_completed': () => ({ text: 'concluiu o primeiro acesso' }),
  'auth.password_changed': () => ({ text: 'trocou a senha' }),
  'auth.totp_changed': () => ({ text: 'trocou o aplicativo autenticador' }),
  'auth.sessions_revoked': sessionsRevoked,
  'server.start': power('ligou o servidor', 'não conseguiu ligar o servidor'),
  'server.stop': power('desligou o servidor', 'não conseguiu desligar o servidor'),
  'server.restart': power('reiniciou o servidor', 'não conseguiu reiniciar o servidor'),
  'server.unexpected_stop': () => ({
    text: 'viu o servidor parar sem ninguém pedir',
    kind: 'power',
    failed: true,
  }),
  'server.unexpected_restart': () => ({
    text: 'viu o servidor reiniciar sozinho',
    kind: 'power',
    failed: true,
  }),
  'server.external_start': () => ({
    text: 'viu o servidor ser ligado fora do painel',
    kind: 'power',
  }),
  'server.changed_outside': () => ({
    text: 'viu o servidor ser alterado fora do painel',
    kind: 'power',
  }),
  'server.start_failed': () => ({
    text: 'não conseguiu ligar o servidor',
    kind: 'power',
    failed: true,
  }),
  'server.started_late': () => ({
    text: 'viu o servidor terminar de ligar depois do prazo',
    kind: 'power',
  }),
  'mod.install': (details) => {
    const name = text(details, 'name');
    return { text: name === undefined ? 'instalou um mod' : `instalou o mod ${name}`, kind: 'mod' };
  },
  'mod.remove': (details) => {
    const title = text(details, 'title');
    const dependents = Array.isArray(details.dependents) ? details.dependents.length : 0;
    return {
      text: title === undefined ? 'removeu um mod' : `removeu o mod ${title}`,
      detail:
        dependents === 0
          ? undefined
          : dependents === 1
            ? 'outro mod dependia dele'
            : `${dependents} outros mods dependiam dele`,
      kind: 'mod',
    };
  },
  'mod.load_failed': (details) => {
    const ids = list(details, 'modIds');
    return {
      text:
        ids.length === 0
          ? 'um mod novo não carregou ao ligar o servidor'
          : `não carregaram ao ligar o servidor: ${ids.join(', ')}`,
      kind: 'mod',
      failed: true,
    };
  },
  'changes.created': (details) => {
    const title = text(details, 'title');
    return {
      text:
        title === undefined
          ? 'deixou uma mudança pendente'
          : `deixou uma mudança pendente: ${title}`,
      kind: 'mod',
    };
  },
  'changes.discarded': (details) => {
    const count = details.count;
    const text_ =
      typeof count === 'number' && count > 1
        ? `descartou ${count} mudanças pendentes`
        : 'descartou uma mudança pendente';
    return { text: text_, kind: 'mod' };
  },
  'changes.replaced': () => ({
    text: 'substituiu uma mudança pendente de outra pessoa',
    kind: 'mod',
  }),
  'changes.undone': (details) => {
    const keys = Array.isArray(details.keys)
      ? details.keys.filter((key): key is string => typeof key === 'string')
      : [];
    const parts = [
      keys.length > 0 ? `Linhas restauradas: ${keys.join(', ')}.` : undefined,
      details.externalEdit === true ? 'O arquivo tinha sido editado fora do painel.' : undefined,
    ].filter((part): part is string => part !== undefined);
    return {
      text: 'desfez as últimas mudanças do servidor',
      kind: 'mod',
      ...(parts.length > 0 && { detail: parts.join(' ') }),
    };
  },
  'changes.applied': () => ({ text: 'aplicou as mudanças pendentes', kind: 'mod' }),
  'changes.outside_edit': () => ({
    text: 'viu o arquivo de opções do mundo ser editado fora do painel',
    kind: 'mod',
  }),
  'backup.lock_recovered': () => ({
    text: 'liberou o bloqueio de um backup que ficou preso',
    kind: 'backup',
  }),
  'backup.failed': (details) => {
    const reason = text(details, 'reason');
    return {
      text: reason === 'missed' ? 'não fez o backup diário' : 'não conseguiu fazer o backup diário',
      detail: reason === undefined ? undefined : BACKUP_REASONS[reason],
      kind: 'backup',
      failed: true,
    };
  },
  'alert.acknowledged': (details) => ({
    text:
      details.kind === 'backup.failed'
        ? 'marcou a falha do backup como vista'
        : 'marcou um alerta como visto',
    kind: 'backup',
  }),
  'user.created': () => ({ text: 'criou uma conta de acesso' }),
  'user.reset': () => ({ text: 'redefiniu o acesso de uma conta' }),
  'autoshutdown.changed': () => ({ text: 'mudou o desligamento autom�tico', kind: 'power' }),
  'autoshutdown.suspended': () => ({
    text: 'suspendeu o desligamento autom�tico por precau��o',
    kind: 'power',
  }),
  'autoshutdown.resumed': () => ({ text: 'retomou o desligamento autom�tico', kind: 'power' }),
};

const GENERIC: ActivityDescription = { text: 'fez uma ação' };

function isKnown(action: string): action is ActivityAction {
  return Object.hasOwn(DESCRIBERS, action);
}

// The sentence of an action in pt-BR, from its type and details. The details come from the
// server and are only ever shown as text. An unknown type or missing details give a plain sentence,
// never "undefined".
export function describeActivity(action: string, details: Details): ActivityDescription {
  return isKnown(action) ? DESCRIBERS[action](details) : GENERIC;
}
