import type { SelfCheckDir, SelfCheckReason, ServerWrites } from '@dz/shared';

import { Banner } from '@/shared/ui/Banner';
import { InfoCircleIcon, WifiOffIcon } from '@/shared/ui/icons';

const DIR_LABELS: Record<SelfCheckDir, string> = {
  server: 'configurações do servidor',
  logs: 'logs',
  workshop: 'mods do Workshop',
  steamapps: 'arquivos do jogo',
  run: 'pasta de trabalho do dashboard',
};

// A new reason in @dz/shared without a line here fails the typecheck.
const REASON_LABELS: Record<SelfCheckReason, string> = {
  MISSING_DIR: 'a pasta não existe',
  NOT_READABLE: 'não dá para ler',
  NOT_WRITABLE: 'não dá para gravar',
  RENAME_FAILED: 'não dá para renomear arquivos',
  OWNER_MISMATCH: 'o dono da pasta é outro usuário',
  INI_NOT_FOUND: 'o arquivo de configurações não foi encontrado',
  TIMEOUT: 'a pasta demorou demais para responder',
};

function describeFailure(dir: SelfCheckDir, reason: SelfCheckReason): string {
  return `${DIR_LABELS[dir]}: ${REASON_LABELS[reason]}`;
}

// No real server is being controlled: fixed at the top, with nothing to close it.
export function SimulationStrip() {
  return (
    <Banner
      tone="neutral"
      icon={<InfoCircleIcon />}
      title="Simulação: nenhum servidor real está sendo controlado"
    />
  );
}

// The self-check failed, so the dashboard writes nothing (ADR-0010).
export function WritesBlockedNotice({ writes }: { writes: ServerWrites }) {
  if (!writes.blocked) return null;
  const reasons = writes.reasons.map(({ dir, reason }) => describeFailure(dir, reason));

  return (
    <Banner
      tone="danger"
      title="Gravações bloqueadas"
      description={`${reasons.join('; ')}. Peça a quem tem acesso à VPS para conferir as pastas e reiniciar o dashboard.`}
    />
  );
}

// The stream of events is down: what is on screen is the last thing known.
export function ConnectionLostNotice() {
  return (
    <Banner
      tone="neutral"
      icon={<WifiOffIcon />}
      title="Sem conexão, tentando reconectar"
      description="O que aparece abaixo é a última informação recebida."
    />
  );
}
