import type { ActivityAction, ActivityAuthor } from '@dz/shared';

import { ERROR_MESSAGES, type ApiErrorCode } from '@/shared/api/errors';
import { formatTime } from '@/shared/utils/datetime';

import type { ActivityKind } from '../types';

// One option of the world in the list of an action: the name in Portuguese and, when the action
// changed its value, the value before and after, as the person saw them.
export interface ActivityOption {
  name: string;
  before?: string;
  after?: string;
}

// The most options the list of an item shows; the rest is "e mais N".
export const ACTIVITY_OPTIONS_MAX = 15;

export interface ActivityDescription {
  // What happened, to read after the name of the author: "ligou o servidor".
  text: string;
  detail?: string;
  // The options of the world the action touched, with before and after when it changed them.
  options?: ActivityOption[];
  // How many more options than `options` the action touched.
  more?: number;
  kind?: ActivityKind;
  // The mark of the avatar turns red.
  failed?: boolean;
}

type Details = Readonly<Record<string, unknown>>;

const text = (details: Details, key: string): string | undefined => {
  const value = details[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

const DENIED_WHAT: Readonly<Record<string, string>> = {
  'POST /api/mods': 'instalar um mod',
  'POST /api/mods/:workshopId/remove': 'remover um mod',
  'POST /api/world/changes': 'editar o Mundo',
  'DELETE /api/changes/:id': 'descartar uma mudança pendente',
  'POST /api/changes/discard-all': 'descartar as mudanças pendentes',
  'GET /api/backups': 'ver os backups',
  'POST /api/backups': 'criar um backup',
  'GET /api/server/log': 'ver o log do jogo',
  'GET /api/server/start-failure/log': 'ver o log do jogo',
  'PUT /api/auto-shutdown': 'configurar o desligamento automático',
  'POST /api/alerts/:id/ack': 'dispensar um alerta',
};

const permissionDenied = (details: Details): ActivityDescription => {
  const method = text(details, 'method');
  const route = text(details, 'route');
  const key = `${method ?? ''} ${route ?? ''}`;
  const what = Object.hasOwn(DENIED_WHAT, key) ? DENIED_WHAT[key] : undefined;
  return {
    text: what
      ? `tentou ${what}, e o perfil dele não permite`
      : 'tentou uma ação que o perfil dele não permite',
    failed: true,
  };
};

const list = (details: Details, key: string): string[] => {
  const value = details[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item !== '');
};

const count = (details: Details, key: string): number | undefined => {
  const value = details[key];
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
};

// The options the server kept in the details: `name`, and `before` and `after` when it changed
// them. What does not look like an option is left out, and the list shows at most 15.
function optionsOf(details: Details, key: string, total?: number) {
  const value = details[key];
  const all = (Array.isArray(value) ? value : []).flatMap((item: unknown): ActivityOption[] => {
    if (typeof item !== 'object' || item === null) return [];
    const record = item as Details;
    const name = text(record, 'name') ?? text(record, 'key');
    if (name === undefined) return [];
    const before = text(record, 'before');
    const after = text(record, 'after');
    return [
      { name, ...(before !== undefined && { before }), ...(after !== undefined && { after }) },
    ];
  });
  const options = all.slice(0, ACTIVITY_OPTIONS_MAX);
  const more = Math.max((total ?? all.length) - options.length, 0);
  return { options, more };
}

// The changes of the world are listed beside the sentence; nothing is added when there are none.
function withOptions(
  base: ActivityDescription,
  { options, more }: { options: ActivityOption[]; more: number },
): ActivityDescription {
  if (options.length === 0) return base;
  return { ...base, options, ...(more > 0 && { more }) };
}

function optionCount(count: number): string {
  return count === 1 ? '1 opção' : `${count} opções`;
}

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

// The stop that the automatic shutdown orders is the only one the Sistema does: it says why.
const IDLE_STOP = power(
  'desligou o servidor por inatividade',
  'não conseguiu desligar o servidor por inatividade',
);

function autoShutdownChanged(details: Details): ActivityDescription {
  const enabled = details.enabled;
  const minutes = count(details, 'minutes');
  const previousMinutes = count(details, 'previousMinutes');
  if (typeof enabled !== 'boolean' || typeof details.previousEnabled !== 'boolean') {
    return { text: 'mudou o desligamento automático', kind: 'power' };
  }
  if (!enabled) {
    return {
      text: details.previousEnabled
        ? 'desativou o desligamento automático'
        : 'mudou o desligamento automático',
      kind: 'power',
    };
  }
  if (!details.previousEnabled) {
    return {
      text: `ativou o desligamento automático${minutes === undefined ? '' : ` (${minutes} min)`}`,
      kind: 'power',
    };
  }
  if (minutes === undefined || previousMinutes === undefined || minutes === previousMinutes) {
    return { text: 'mudou o desligamento automático', kind: 'power' };
  }
  return {
    text: `mudou o desligamento automático de ${previousMinutes} para ${minutes} min`,
    kind: 'power',
  };
}

// What the Sistema saw that makes it wait, by reason: the same causes as the card of the Painel.
const SUSPEND_REASONS: Readonly<Record<string, string>> = {
  players_unknown: 'não conseguiu confirmar se há jogadores',
  server_problem: 'viu o servidor com problema',
  controller_unreachable: 'ficou sem contato com o servidor',
  writes_blocked: 'viu as gravações bloqueadas',
  operation_running: 'viu uma operação em andamento',
  backup_running: 'viu um backup em andamento',
  backup_window: 'entrou na janela do backup',
};

function autoShutdownSuspended(details: Details): ActivityDescription {
  const reason = text(details, 'reason');
  const cause =
    reason !== undefined && Object.hasOwn(SUSPEND_REASONS, reason)
      ? SUSPEND_REASONS[reason]
      : undefined;
  return {
    text:
      cause === undefined
        ? 'colocou o desligamento automático em espera'
        : `${cause}; desligamento automático em espera`,
    kind: 'power',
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
  'auth.permission_denied': permissionDenied,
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
    if (details.type === 'sandbox.set') {
      const { options, more } = optionsOf(details, 'settings', count(details, 'count'));
      const total = count(details, 'count') ?? options.length;
      return withOptions(
        {
          text: total === 0 ? 'alterou opções do Mundo' : `alterou ${optionCount(total)} do Mundo`,
          kind: 'world',
        },
        { options, more },
      );
    }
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
    const total = details.count;
    const text_ =
      typeof total === 'number' && total > 1
        ? `descartou ${total} mudanças pendentes`
        : 'descartou uma mudança pendente';
    const changes = Array.isArray(details.changes) ? details.changes : [];
    const worldOnly =
      changes.length > 0 &&
      changes.every((item) => (item as Details | null)?.type === 'sandbox.set');
    if (!worldOnly) return { text: text_, kind: 'mod' };
    const { options, more } = optionsOf(
      { options: changes.map((item) => ({ name: (item as Details).title })) },
      'options',
      typeof total === 'number' ? total : undefined,
    );
    return withOptions({ text: text_, kind: 'world' }, { options, more });
  },
  'changes.replaced': (details) => {
    const replaced = details.replaced as Details | undefined;
    const title = replaced && text(replaced, 'title');
    if (!replaced || replaced.type !== 'sandbox.set') {
      return { text: 'substituiu uma mudança pendente de outra pessoa', kind: 'mod' };
    }
    return {
      text:
        title === undefined
          ? 'substituiu uma mudança pendente de outra pessoa no Mundo'
          : `substituiu uma mudança pendente de outra pessoa em ${title}`,
      kind: 'world',
    };
  },
  'changes.undone': (details) => {
    const keys = Array.isArray(details.keys)
      ? details.keys.filter((key): key is string => typeof key === 'string')
      : [];
    const parts = [
      keys.length > 0 ? `Linhas restauradas: ${keys.join(', ')}.` : undefined,
      details.externalEdit === true ? 'O arquivo tinha sido editado fora do painel.' : undefined,
    ].filter((part): part is string => part !== undefined);
    const options = optionsOf(details, 'settings');
    const onlyWorld = options.options.length > 0 && keys.length === options.options.length;
    return withOptions(
      {
        text: 'desfez as últimas mudanças do servidor',
        kind: onlyWorld ? 'world' : 'mod',
        ...(parts.length > 0 && { detail: parts.join(' ') }),
      },
      options,
    );
  },
  'changes.applied': (details) => {
    const options = optionsOf(details, 'settings');
    const mods = Array.isArray(details.mods) ? details.mods.length : 0;
    const kind = options.options.length > 0 && mods === 0 ? 'world' : 'mod';
    return withOptions({ text: 'aplicou as mudanças pendentes', kind }, options);
  },
  'changes.outside_edit': (details) =>
    withOptions(
      { text: 'viu o arquivo de opções do mundo ser editado fora do painel', kind: 'world' },
      optionsOf({ options: list(details, 'keys').map((name) => ({ name })) }, 'options'),
    ),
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
  'backup.requested': () => ({ text: 'pediu um backup agora', kind: 'backup' }),
  'backup.request_succeeded': () => ({ text: 'teve o backup pedido concluído', kind: 'backup' }),
  'backup.request_failed': (details) => {
    const reason = text(details, 'reason');
    return {
      text: 'teve o backup pedido falhar',
      detail: reason === undefined ? undefined : BACKUP_REASONS[reason],
      kind: 'backup',
      failed: true,
    };
  },
  'backup.request_expired': () => ({
    text: 'pediu um backup que o servidor não chegou a iniciar',
    kind: 'backup',
    failed: true,
  }),
  'alert.acknowledged': (details) => ({
    text:
      details.kind === 'backup.failed'
        ? 'marcou a falha do backup como vista'
        : 'marcou um alerta como visto',
    kind: 'backup',
  }),
  'user.created': () => ({ text: 'criou uma conta de acesso' }),
  'user.reset': () => ({ text: 'redefiniu o acesso de uma conta' }),
  'user.role_changed': (details) => ({
    text:
      details.to === 'operator'
        ? 'mudou o perfil de uma conta para Operador'
        : details.to === 'admin'
          ? 'mudou o perfil de uma conta para Administrador'
          : 'mudou o perfil de uma conta',
  }),
  'autoshutdown.changed': autoShutdownChanged,
  'autoshutdown.suspended': autoShutdownSuspended,
  'autoshutdown.resumed': () => ({
    text: 'voltou a contar o desligamento automático',
    kind: 'power',
  }),
};

const GENERIC: ActivityDescription = { text: 'fez uma ação' };

function isKnown(action: string): action is ActivityAction {
  return Object.hasOwn(DESCRIBERS, action);
}

// The sentence of an action in pt-BR, from its type and details. The details come from the
// server and are only ever shown as text. An unknown type or missing details give a plain sentence,
// never "undefined".
export function describeActivity(
  action: string,
  details: Details,
  author?: Pick<ActivityAuthor, 'kind'>,
): ActivityDescription {
  if (action === 'server.stop' && author?.kind === 'system') return IDLE_STOP(details);
  return isKnown(action) ? DESCRIBERS[action](details) : GENERIC;
}
