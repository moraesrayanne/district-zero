import { IP_RETENTION_DAYS } from '@dz/shared';
import { useRef, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { isApiError } from '@/shared/api/errors';
import { EmptyState } from '@/shared/ui/EmptyState';
import { NavIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { Skeleton } from '@/shared/ui/primitives/skeleton';

import { useActivityTimeline } from '../hooks/useActivityTimeline';

import { ActivityTimeline } from './ActivityTimeline';

function TimelineSkeleton() {
  return (
    <div role="status" aria-label="Carregando a atividade" className="flex flex-col">
      <Skeleton className="mt-2 mb-3 h-3.5 w-40" />
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-start gap-3 border-b border-hover py-3">
          <Skeleton className="mt-1.5 h-3.5 w-[52px]" />
          <Skeleton className="size-[30px] rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

const added = (count: number) =>
  count === 1 ? '1 ação acrescentada' : `${count} ações acrescentadas`;

// The Atividade screen (DZ Atividade): who did what on the server, by day, newest first. The
// older ones come with "Carregar mais", never by scrolling, so the keyboard and the screen reader
// choose when.
export function ActivityPage() {
  const timeline = useActivityTimeline();
  const { data, hasNextPage, isFetchingNextPage, isFetchNextPageError } = timeline;
  const [announcement, setAnnouncement] = useState('');
  const status = useRef<HTMLParagraphElement>(null);

  const items = data?.pages.flatMap((page) => page.items) ?? [];

  async function loadMore() {
    if (isFetchingNextPage) return;
    const before = items.length;
    const result = await timeline.fetchNextPage();
    if (result.isError) return;
    const now = result.data?.pages.flatMap((page) => page.items).length ?? before;
    setAnnouncement(added(now - before));
    // The button leaves with the last page: the focus goes to the message, not to the page top.
    if (!result.hasNextPage) status.current?.focus();
  }

  return (
    <>
      <PageHeader eyebrow="Quem fez o quê no servidor" title="Atividade" />
      <div className="flex max-w-[900px] flex-col gap-(--dz-gap)">
        <p className="text-[13px] text-text-muted">
          O endereço IP de cada ação é registrado e guardado por {IP_RETENTION_DAYS} dias. Ele não
          aparece nesta tela.
        </p>

        {timeline.isError && !data && (
          <EmptyState
            role="alert"
            title="Não foi possível carregar a atividade"
            description={
              isApiError(timeline.error)
                ? timeline.error.message
                : 'Não deu para ler o histórico agora. Tente de novo em instantes.'
            }
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  void timeline.refetch();
                }}
              >
                Tentar de novo
              </Button>
            }
          />
        )}
        {timeline.isPending && !timeline.isError && <TimelineSkeleton />}
        {data && items.length === 0 && (
          <EmptyState
            icon={<NavIcon name="atividade" strokeWidth={1.4} />}
            title="Nenhuma atividade ainda"
            description="Quando alguém ligar o servidor, instalar um mod ou mudar uma opção, aparece aqui. Ações automáticas aparecem como Sistema."
          />
        )}
        <ActivityTimeline items={items} />

        {isFetchNextPageError && (
          <p role="alert" className="text-[13px] text-text-muted">
            Não foi possível carregar mais ações. As que já aparecem continuam aqui.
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
