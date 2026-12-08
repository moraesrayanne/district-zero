import { useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { ShellFooter } from '@/app/layout/ShellFooter';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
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
import { useDashboardActions, useDashboardSnapshot } from '../hooks/useDashboard';
import { useStatusToasts } from '../hooks/useStatusToasts';
import type { DashboardSnapshot } from '../types';

import { DashboardAlerts } from './DashboardAlerts';
import { DashboardSkeleton } from './DashboardSkeleton';
import { DevScenarios } from './DevScenarios';
import { HistoryCard } from './HistoryCard';
import { LogCard } from './LogCard';
import { MetricsGrid } from './MetricsGrid';
import { PAGE_TITLE } from './page-title';
import { PlayersCard } from './PlayersCard';
import { ServerCard } from './ServerCard';
import { Shortcuts } from './Shortcuts';

type Dialog = 'start' | 'stop' | 'restart';

// Start on the phone is a green action, unlike the neutral primary button.
const START_GREEN =
  'bg-state-on text-state-on-solid-fg available:hover:bg-state-on/90 available:hover:text-state-on-solid-fg';

function blockedReasonOf(snapshot: DashboardSnapshot): BlockedReason | undefined {
  if (snapshot.backup.running) return 'backup';
  if (snapshot.status === 'offline') return 'offline';
  if (['starting', 'updating', 'stopping'].includes(snapshot.status)) return 'transition';
  return undefined;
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
  if (pending.length === 0) return playersLine.trim();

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
  const [metric, setMetric] = useState<MetricId>('cpu');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pendingClosed, setPendingClosed] = useState(false);
  const snapshot = query.data;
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
        <DevScenarios />
      </>
    );
  }

  const { status, players, pending } = snapshot;
  const blockedReason = blockedReasonOf(snapshot);
  const live = isLive(status);
  const clock = new Date(snapshot.now);

  const askStop = () => {
    if (players.length > 0) setDialog('stop');
    else actions.stop.mutate();
  };
  const askRestart = () => {
    if (players.length > 0 || pending.length > 0) setDialog('restart');
    else actions.restart.mutate();
  };
  const askStart = () => {
    // The phone confirms before it starts: a thumb can reach that button by accident.
    if (isMobile) setDialog('start');
    else actions.start.mutate();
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

  const playersForDialog = players.map((player) => ({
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
      onEnabledChange={(enabled) => actions.setAutoShutdown.mutate({ enabled })}
      onMinutesChange={(minutes) => actions.setAutoShutdown.mutate({ minutes })}
    />
  );

  const dialogs = (
    <>
      <ConfirmDialog
        open={dialog === 'stop'}
        onOpenChange={(open) => !open && setDialog(null)}
        tone="danger"
        title={`Desligar com ${plural(players.length, 'jogador', 'jogadores')} online?`}
        description="Eles serão desconectados. O jogo salva o mundo antes de desligar."
        confirmLabel="Desligar mesmo assim"
        players={playersForDialog}
        onConfirm={() => actions.stop.mutateAsync()}
      />
      <ConfirmDialog
        open={dialog === 'restart'}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Reiniciar o servidor?"
        description={restartBody(snapshot)}
        confirmLabel={pending.length > 0 ? 'Reiniciar e aplicar' : 'Reiniciar'}
        players={playersForDialog}
        pendingItems={pendingForDialog}
        onConfirm={() => actions.restart.mutateAsync()}
      />
      <ConfirmDialog
        open={dialog === 'start'}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Ligar o servidor?"
        description="Costuma levar de 2 a 4 minutos. Você acompanha as etapas aqui."
        confirmLabel="Ligar"
        confirmClassName={START_GREEN}
        pendingItems={pendingForDialog}
        onConfirm={() => actions.start.mutateAsync()}
      />
    </>
  );

  if (isMobile) {
    return (
      <>
        <PageHeader
          title={PAGE_TITLE}
          alerts={
            <DashboardAlerts snapshot={snapshot} layout="mobile" onRestartToApply={askRestart} />
          }
        />
        <ServerCard snapshot={snapshot} layout="mobile" />
        <PlayersCard snapshot={snapshot} layout="mobile" footer={autoShutdown} />
        <MetricsGrid snapshot={snapshot} layout="mobile" />
        <PendingChanges readOnly items={pendingItemsOf(snapshot)} serverStatus={status} />
        <ShellFooter>
          <PowerControls
            layout="mobile"
            status={status}
            blockedReason={blockedReason}
            onStart={askStart}
            onRestart={askRestart}
            onStop={askStop}
          />
        </ShellFooter>
        {dialogs}
        <DevScenarios />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={PAGE_TITLE}
        actions={
          <PowerControls
            layout="bar"
            status={status}
            blockedReason={blockedReason}
            onStart={askStart}
            onRestart={askRestart}
            onStop={askStop}
          />
        }
        alerts={
          <DashboardAlerts snapshot={snapshot} layout="desktop" onRestartToApply={askRestart} />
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
      {(status === 'failed' || status === 'problem') && snapshot.recentLog.length > 0 && (
        <LogCard lines={snapshot.recentLog} />
      )}
      <MetricsGrid snapshot={snapshot} layout="desktop" selected={metric} onSelect={setMetric} />
      <HistoryCard snapshot={snapshot} metric={metric} onMetricChange={setMetric} />
      <Shortcuts snapshot={snapshot} />
      {dialogs}
      <DevScenarios />
    </>
  );
}
