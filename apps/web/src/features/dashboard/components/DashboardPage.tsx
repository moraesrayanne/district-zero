import { PlayersOnlineDetails, type OnlinePlayers, type ServerStatus } from '@dz/shared';
import { useEffect, useState } from 'react';

import { UndoLastChanges } from '@/features/changes';
import { isApiError } from '@/shared/api/errors';
import { PageHeader } from '@/app/layout/PageHeader';
import { ShellFooter } from '@/app/layout/ShellFooter';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { useConnectionStatus } from '@/shared/hooks/useServerEvents';
import { markPanelReady } from '@/shared/utils/performance';
import { AutoShutdownCard } from '@/shared/ui/AutoShutdownCard';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { EmptyState } from '@/shared/ui/EmptyState';
import type { MetricId } from '@/shared/ui/metrics';
import { PendingChanges, type PendingChangeItem } from '@/shared/ui/PendingChanges';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { PowerControls } from '@/shared/ui/PowerControls';
import type { BlockedReason } from '@/shared/ui/power';
import { authorName } from '@/shared/utils/author';

import { formatPlayTime, isLive } from '../format';
import { DASHBOARD_MOCK } from '../config';
import {
  useDashboardActions,
  useDashboardSnapshot,
  useLiveSnapshot,
  useStartFailure,
} from '../hooks/useDashboard';
import { useStatusToasts } from '../hooks/useStatusToasts';
import type { DashboardSnapshot } from '../types';

import { DashboardAlerts } from './DashboardAlerts';
import { DashboardSkeleton } from './DashboardSkeleton';
import { HistoryCard } from './HistoryCard';
import { LogCard } from './LogCard';
import { StartFailurePanel } from './StartFailurePanel';
import { StartFailureSummary } from './StartFailureSummary';
import { MetricsGrid } from './MetricsGrid';
import { ConnectionLostNotice, SimulationStrip, WritesBlockedNotice } from './PanelNotices';
import { PAGE_TITLE } from './page-title';
import { PlayersCard } from './PlayersCard';
import { ServerCard } from './ServerCard';
import { Shortcuts } from './Shortcuts';

type Dialog = 'start' | 'stop' | 'restart';

// Start on the phone is a green action, unlike the neutral primary button.
const START_GREEN =
  'bg-state-on text-state-on-solid-fg available:hover:bg-state-on/90 available:hover:text-state-on-solid-fg';

const OPERATION_VERBS: Partial<Record<string, string>> = {
  start: 'ligando',
  stop: 'desligando',
  restart: 'reiniciando',
};

interface Blocked {
  reason: BlockedReason;
  // "Ana está desligando o servidor": who is doing it, when the state knows.
  message?: string;
}

function operationMessage(snapshot: DashboardSnapshot): string | undefined {
  const { operation } = snapshot;
  const verb = operation && OPERATION_VERBS[operation.kind];
  if (!operation || !verb) return undefined;
  return `${authorName(operation.requestedBy)} está ${verb} o servidor`;
}

function blockedOf(snapshot: DashboardSnapshot, disconnected: boolean): Blocked | undefined {
  if (disconnected || snapshot.status === 'offline') return { reason: 'offline' };
  if (snapshot.backup.running) return { reason: 'backup' };
  const message = operationMessage(snapshot);
  if (['starting', 'updating', 'stopping'].includes(snapshot.status)) {
    return { reason: 'transition', ...(message && { message }) };
  }
  if (snapshot.operation) return { reason: 'operation', ...(message && { message }) };
  return undefined;
}

// The server answered that someone may be playing: the list it saw comes with the answer.
interface PlayersConflict {
  list: OnlinePlayers;
}

function playerRowsOf(list: OnlinePlayers, now: string) {
  if (list.certainty !== 'known') return [];
  return list.players.map((player) => ({
    name: player.name,
    time: player.since ? formatPlayTime(player.since, now) : '—',
  }));
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count > 1 ? many : one}`;
}

function pendingItemsOf(snapshot: DashboardSnapshot): PendingChangeItem[] {
  return snapshot.pending.map(({ id, author, summary, keys, at }) => ({
    id,
    author,
    summary,
    keys,
    at,
  }));
}

function restartBody(snapshot: DashboardSnapshot): string {
  const { players, pending } = snapshot;
  const playersLine = players.length
    ? 'Os jogadores online serão desconectados por alguns minutos. '
    : '';
  if (pending.length === 0)
    return playersLine.trim() || 'O servidor fica fora do ar por alguns minutos.';

  const others = [
    ...new Set(pending.filter((change) => !change.mine).map((change) => authorName(change.author))),
  ];
  const pendingLine = others.length
    ? `As mudanças de ${others.join(' e ')} serão aplicadas junto.`
    : 'Todas as mudanças pendentes serão aplicadas.';
  return `${playersLine}${pendingLine}`;
}

// The Painel (DZ Painel and DZ Painel Mobile). It reads the snapshot of the server from the cache
// and asks the repository to start, restart, stop and change the settings: whether the data is
// the sample or the real server is not its business.
export function DashboardPage() {
  const isMobile = useIsMobile();
  const query = useDashboardSnapshot();
  const actions = useDashboardActions();
  const connection = useConnectionStatus();
  const [metric, setMetric] = useState<MetricId>('cpu');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pendingClosed, setPendingClosed] = useState(false);
  const [conflict, setConflict] = useState<PlayersConflict | null>(null);
  // The status when the dialog opened: if it moves under the person's feet, the dialog says so.
  const [openedAt, setOpenedAt] = useState<ServerStatus | null>(null);
  const snapshot = useLiveSnapshot(query.data);
  const hasState = snapshot !== undefined;
  useEffect(() => {
    if (hasState) markPanelReady();
  }, [hasState]);
  const startFailure = useStartFailure(snapshot?.status === 'failed');
  useStatusToasts(snapshot);

  if (query.isError) {
    return (
      <>
        <PageHeader title={PAGE_TITLE} />
        <EmptyState
          title="Não foi possível carregar o Painel"
          description="Não deu para ler o estado do servidor. Tente de novo em instantes."
          actions={
            <Button variant="secondary" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          }
        />
      </>
    );
  }

  if (!snapshot) {
    return (
      <>
        <DashboardSkeleton />
      </>
    );
  }

  const { status, players, pending } = snapshot;
  // In the sample mode there is no stream, so there is nothing to lose contact with.
  const blocked = blockedOf(snapshot, !DASHBOARD_MOCK && connection === 'offline');
  const blockedReason = blocked?.reason;
  const blockedMessage = blocked?.message;
  const live = isLive(status);
  const clock = new Date(snapshot.now);
  const busy = actions.start.isPending || actions.stop.isPending || actions.restart.isPending;

  const openDialog = (next: Dialog) => {
    setOpenedAt(status);
    setDialog(next);
  };
  const closeDialog = () => {
    setDialog(null);
    setConflict(null);
  };
  const stale = dialog !== null && openedAt !== null && openedAt !== status;

  // Rejects when the server refuses, so a dialog shows the error and stays open.
  const send = async (kind: Dialog, confirmPlayersOnline: boolean): Promise<void> => {
    if (kind === 'start') await actions.start.mutateAsync();
    else await actions[kind].mutateAsync({ confirmPlayersOnline });
  };
  const handleFailure = (kind: Dialog, error: unknown) => {
    const details = isApiError(error) && error.code === 'PLAYERS_ONLINE' ? error.details : null;
    const parsed = PlayersOnlineDetails.safeParse(details);
    if (parsed.success && kind !== 'start') {
      setConflict({ list: parsed.data.players });
      openDialog(kind);
      return;
    }
    toast.error(isApiError(error) ? error.message : 'Não foi possível concluir a ação.');
    // Another operation, the backup or another state: what the screen shows may be out of date.
    void query.refetch();
  };
  // One action at a time: a second click while the first is on its way does nothing.
  const fire = (kind: Dialog) => {
    if (busy) return;
    send(kind, false).catch((error: unknown) => handleFailure(kind, error));
  };

  const askStop = () => {
    if (players.length > 0) openDialog('stop');
    else fire('stop');
  };
  const askRestart = () => {
    // The phone confirms before it restarts: Reiniciar sits next to Desligar under a thumb.
    if (isMobile || players.length > 0 || pending.length > 0) openDialog('restart');
    else fire('restart');
  };
  const askStart = () => {
    // The phone confirms before it starts: a thumb can reach that button by accident.
    if (isMobile) openDialog('start');
    else fire('start');
  };

  const discard = (id: string) => {
    const change = pending.find((candidate) => candidate.id === id);
    actions.discard.mutate(id, {
      onSuccess: () =>
        toast.success(`Mudança de ${change ? authorName(change.author) : ''} descartada`, {
          description: 'O valor anterior foi restaurado.',
        }),
    });
  };
  const discardAll = () => {
    actions.discardAll.mutate(undefined, {
      onSuccess: () =>
        toast.success('Todas as mudanças foram descartadas', {
          description: 'Os valores anteriores foram restaurados.',
        }),
    });
  };

  const disconnectedNotice = !DASHBOARD_MOCK && connection === 'offline' && (
    <ConnectionLostNotice />
  );
  const unsure = conflict?.list.certainty === 'unknown';
  const playersForDialog =
    conflict?.list.certainty === 'known'
      ? playerRowsOf(conflict.list, snapshot.now)
      : players.map((player) => ({
          name: player.name,
          time: formatPlayTime(player.joinedAt, snapshot.now),
        }));
  const pendingForDialog = pending.map((change) => ({
    who: authorName(change.author),
    text: change.summary,
    notMine: !change.mine,
  }));

  const autoShutdown = (
    <AutoShutdownCard
      layout={isMobile ? 'line' : 'card'}
      enabled={snapshot.autoShutdown.enabled}
      minutes={snapshot.autoShutdown.minutes}
      remainingMin={status === 'on' ? (snapshot.autoShutdown.remainingMin ?? undefined) : undefined}
      countdownStartedAt={snapshot.autoShutdown.countdownStartedAt ?? undefined}
      playersOnline={live ? players.length : 0}
      unavailable={!DASHBOARD_MOCK}
      onEnabledChange={(enabled) => actions.setAutoShutdown.mutate({ enabled })}
      onMinutesChange={(minutes) => actions.setAutoShutdown.mutate({ minutes })}
    />
  );

  const dialogs = (
    <>
      <ConfirmDialog
        open={dialog === 'stop'}
        onOpenChange={(open) => !open && closeDialog()}
        tone="danger"
        title={
          unsure
            ? 'Desligar sem saber quem está jogando?'
            : `Desligar com ${plural(playersForDialog.length, 'jogador', 'jogadores')} online?`
        }
        description={
          unsure
            ? 'Não foi possível confirmar quem está jogando. Quem estiver online será desconectado.'
            : 'Eles serão desconectados. O jogo salva o mundo antes de desligar.'
        }
        confirmLabel="Desligar mesmo assim"
        players={playersForDialog}
        stale={stale}
        onConfirm={() => send('stop', true)}
      />
      <ConfirmDialog
        open={dialog === 'restart'}
        onOpenChange={(open) => !open && closeDialog()}
        title="Reiniciar o servidor?"
        description={
          unsure
            ? `Não foi possível confirmar quem está jogando. ${restartBody(snapshot)}`.trim()
            : restartBody(snapshot)
        }
        confirmLabel={pending.length > 0 ? 'Reiniciar e aplicar' : 'Reiniciar'}
        players={playersForDialog}
        pendingItems={pendingForDialog}
        stale={stale}
        onConfirm={() => send('restart', true)}
      />
      <ConfirmDialog
        open={dialog === 'start'}
        onOpenChange={(open) => !open && closeDialog()}
        title="Ligar o servidor?"
        description="Costuma levar de 2 a 4 minutos. Você acompanha as etapas aqui."
        confirmLabel="Ligar"
        confirmClassName={START_GREEN}
        pendingItems={pendingForDialog}
        stale={stale}
        onConfirm={() => send('start', false)}
      />
    </>
  );

  if (isMobile) {
    return (
      <>
        {snapshot.simulated && <SimulationStrip />}
        <PageHeader
          title={PAGE_TITLE}
          alerts={
            <>
              {disconnectedNotice}
              <WritesBlockedNotice writes={snapshot.writes} />
              <DashboardAlerts snapshot={snapshot} layout="mobile" onRestartToApply={askRestart} />
            </>
          }
        />
        <ServerCard snapshot={snapshot} layout="mobile" />
        {status === 'failed' &&
          (DASHBOARD_MOCK
            ? snapshot.recentLog.length > 0 && (
                <StartFailureSummary sampleLines={snapshot.recentLog} />
              )
            : !startFailure.isPending && <StartFailureSummary failure={startFailure.data} />)}
        <PlayersCard snapshot={snapshot} layout="mobile" footer={autoShutdown} />
        <MetricsGrid snapshot={snapshot} layout="mobile" />
        <PendingChanges readOnly items={pendingItemsOf(snapshot)} serverStatus={status} />
        <ShellFooter>
          <PowerControls
            layout="mobile"
            status={status}
            blockedReason={blockedReason}
            blockedMessage={blockedMessage}
            onStart={askStart}
            onRestart={askRestart}
            onStop={askStop}
          />
        </ShellFooter>
        {dialogs}
      </>
    );
  }

  return (
    <>
      {snapshot.simulated && <SimulationStrip />}
      <PageHeader
        title={PAGE_TITLE}
        actions={
          <PowerControls
            layout="bar"
            status={status}
            blockedReason={blockedReason}
            blockedMessage={blockedMessage}
            onStart={askStart}
            onRestart={askRestart}
            onStop={askStop}
          />
        }
        alerts={
          <>
            {disconnectedNotice}
            <WritesBlockedNotice writes={snapshot.writes} />
            <DashboardAlerts snapshot={snapshot} layout="desktop" onRestartToApply={askRestart} />
          </>
        }
      />
      {!pendingClosed && (
        <PendingChanges
          items={pendingItemsOf(snapshot)}
          serverStatus={status}
          now={clock}
          onDiscard={discard}
          onDiscardAll={discardAll}
          onApply={status === 'on' && !snapshot.externalStart ? askRestart : undefined}
          onDismiss={() => setPendingClosed(true)}
        />
      )}
      <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] gap-(--dz-gap)">
        <ServerCard snapshot={snapshot} layout="desktop" />
        <PlayersCard snapshot={snapshot} layout="desktop" />
        {autoShutdown}
      </div>
      {status === 'failed' && !DASHBOARD_MOCK && !startFailure.isPending && (
        <StartFailurePanel failure={startFailure.data ?? undefined} undo={<UndoLastChanges />} />
      )}
      {DASHBOARD_MOCK &&
        (status === 'failed' || status === 'problem') &&
        snapshot.recentLog.length > 0 && <LogCard lines={snapshot.recentLog} />}
      <MetricsGrid snapshot={snapshot} layout="desktop" selected={metric} onSelect={setMetric} />
      <HistoryCard snapshot={snapshot} metric={metric} onMetricChange={setMetric} />
      <Shortcuts snapshot={snapshot} />
      {dialogs}
    </>
  );
}
