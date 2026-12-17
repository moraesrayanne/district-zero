import { PLAYER_HISTORY_RETENTION_DAYS } from '@dz/shared';
import { Link } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { groupByDay } from '@/features/activity';
import { isApiError } from '@/shared/api/errors';
import { EmptyState } from '@/shared/ui/EmptyState';
import { NavIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { SegmentedControl } from '@/shared/ui/SegmentedControl';

import { usePlayerHistory } from '../hooks/usePlayerHistory';

import { PlayerVisit } from './PlayerVisit';

const WINDOWS = [
  { value: '7', label: '7 dias' },
  { value: '30', label: '30 dias' },
  { value: String(PLAYER_HISTORY_RETENTION_DAYS), label: `${PLAYER_HISTORY_RETENTION_DAYS} dias` },
] as const;

function VisitsSkeleton() {
  return (
    <div role="status" aria-label="Carregando o histórico" className="flex flex-col">
      <Skeleton className="mt-2 mb-3 h-3.5 w-40" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3 border-b border-hover py-3">
          <Skeleton className="size-[30px] rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

const added = (count: number) =>
  count === 1 ? '1 visita acrescentada' : `${count} visitas acrescentadas`;

// Who came in and when, by day, newest first (BKP-04, ADR-0017). Only the name in the game and the
// two times are kept, for the term the API says. The older ones come with "Carregar mais", never by
// scrolling, so the keyboard and the screen reader choose when.
export function PlayerHistoryPage() {
  const [days, setDays] = useState<string>(WINDOWS[0].value);
  const history = usePlayerHistory(Number(days));
  const { data, hasNextPage, isFetchingNextPage, isFetchNextPageError } = history;
  const [announcement, setAnnouncement] = useState('');
  const status = useRef<HTMLParagraphElement>(null);

  const visits = useMemo(() => data?.pages.flatMap((page) => page.items) ?? [], [data]);
  const grouped = useMemo(
    () =>
      groupByDay(
        visits.map((visit) => ({ visit, at: visit.joinedAt })),
        new Date(),
      ),
    [visits],
  );
  const serverNow = data?.pages[0]?.serverNow ?? new Date().toISOString();
  const retention = data?.pages[0]?.retentionDays ?? PLAYER_HISTORY_RETENTION_DAYS;

  async function loadMore() {
    if (isFetchingNextPage) return;
    const before = visits.length;
    const result = await history.fetchNextPage();
    if (result.isError) return;
    const now = result.data?.pages.flatMap((page) => page.items).length ?? before;
    setAnnouncement(added(now - before));
    // The button leaves with the last page: the focus goes to the message, not to the page top.
    if (!result.hasNextPage) status.current?.focus();
  }

  return (
    <>
      <PageHeader eyebrow="Quem entrou no servidor" title="Histórico de jogadores" />
      <div className="flex max-w-[900px] flex-col gap-(--dz-gap)">
        <p>
          <Link to="/" className="text-[13px] text-text-muted underline underline-offset-2">
            Voltar ao Painel
          </Link>
        </p>
        <p className="text-[13px] text-text-muted">
          Guardamos {retention} dias: só o nome no jogo e os horários de entrada e de saída. Não
          guardamos o endereço IP nem o identificador da Steam.
        </p>
        <SegmentedControl
          label="Período"
          items={WINDOWS}
          value={days}
          onChange={setDays}
          className="self-start"
        />

        {history.isError && !data && (
          <EmptyState
            role="alert"
            title="Não foi possível carregar o histórico"
            description={
              isApiError(history.error)
                ? history.error.message
                : 'Não deu para ler o histórico agora. Tente de novo em instantes.'
            }
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  void history.refetch();
                }}
              >
                Tentar de novo
              </Button>
            }
          />
        )}
        {history.isPending && !history.isError && <VisitsSkeleton />}
        {data && visits.length === 0 && (
          <EmptyState
            icon={<NavIcon name="atividade" strokeWidth={1.4} />}
            title="Ninguém entrou neste período"
            description="Quando alguém entrar no servidor, a visita aparece aqui. O histórico começa no dia em que foi ligado: o que veio antes não é importado."
          />
        )}
        {grouped.map((day) => (
          <section key={day.label} aria-label={day.label}>
            <h2 className="mt-2 mb-1.5 text-[13px] font-semibold text-text-muted">{day.label}</h2>
            <ol>
              {day.items.map(({ visit }) => (
                <PlayerVisit
                  key={`${visit.name}-${visit.joinedAt}`}
                  visit={visit}
                  serverNow={serverNow}
                />
              ))}
            </ol>
          </section>
        ))}

        {isFetchNextPageError && (
          <p role="alert" className="text-[13px] text-text-muted">
            Não foi possível carregar mais visitas. As que já aparecem continuam aqui.
          </p>
        )}
        {hasNextPage && (
          <div>
            <Button
              variant="secondary"
              loading={isFetchingNextPage}
              aria-disabled={isFetchingNextPage || undefined}
              onClick={() => {
                void loadMore();
              }}
            >
              {isFetchingNextPage
                ? 'Carregando'
                : isFetchNextPageError
                  ? 'Tentar de novo'
                  : 'Carregar mais'}
            </Button>
          </div>
        )}
        <p ref={status} role="status" tabIndex={-1} className="sr-only">
          {announcement}
        </p>
      </div>
    </>
  );
}
