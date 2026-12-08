import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { PageHeader } from '@/app/layout/PageHeader';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { Skeleton } from '@/shared/ui/primitives/skeleton';
import { SegmentedControl } from '@/shared/ui/SegmentedControl';
import { cn } from '@/shared/utils/cn';

import { useServerLog } from '../hooks/useServerLog';
import type { LogFilter, LogLine } from '../types';

import { LogLineRow } from './LogLineRow';

// The picker of sample states is for development: the condition stays inline, so the build drops
// the import (and the scenarios) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

const FILTERS = [
  { value: 'all', label: 'Tudo' },
  { value: 'warn', label: 'Avisos' },
  { value: 'error', label: 'Erros' },
] as const;

const COPIED_MS = 1800;
const FILE_NAME = 'server-console.txt';

function matches(filter: LogFilter, { level }: LogLine): boolean {
  if (filter === 'all') return true;
  return filter === 'warn' ? level !== 'INFO' : level === 'ERROR';
}

function PauseIcon({ paused }: { paused: boolean }) {
  return (
    <svg aria-hidden width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
      <path d={paused ? 'M4 2.5l9 5.5-9 5.5z' : 'M4 2.5h3v11H4zM9 2.5h3v11H9z'} />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      aria-hidden
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <rect x="5" y="5" width="9" height="9" rx="1.5" />
      <path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" />
    </svg>
  );
}

// The Log screen (DZ Log): the server console, read only. Pausing freezes what is on screen while
// the reading goes on behind it, and says how many lines came in meanwhile.
export function LogPage() {
  const { lines, isError, refetch } = useServerLog();
  const [filter, setFilter] = useState<LogFilter>('all');
  // How many lines existed when the person paused; null while it runs.
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const total = lines?.length ?? 0;
  const paused = pausedAt !== null;
  const shown = (paused ? lines?.slice(0, pausedAt) : lines)?.filter((line) =>
    matches(filter, line),
  );
  const newCount = paused ? total - pausedAt : 0;

  // Following the end: every new line brings the view down, unless the person paused.
  useEffect(() => {
    if (paused) return;
    const element = box.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [paused, shown?.length]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);

  const togglePause = () => {
    setPausedAt(paused ? null : total);
  };

  const copy = async () => {
    const text = (shown ?? [])
      .map((line) => `${line.time} ${line.level} ${line.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast.error('Não foi possível copiar o log');
    }
  };

  return (
    <div className="flex min-h-[420px] flex-1 flex-col gap-3.5 md:h-[calc(100dvh-54px)] md:flex-none">
      <PageHeader
        eyebrow="Somente leitura · não aceita comandos"
        title="Log do servidor"
        actions={
          <div className="flex items-center gap-2">
            <SegmentedControl
              label="Nível"
              items={FILTERS}
              value={filter}
              onChange={setFilter}
              className="rounded-sm"
              itemClassName="px-2.5 py-[5px] text-[12.5px]"
            />
            <Button
              variant="secondary"
              className="px-3 py-[7px]"
              iconStart={<PauseIcon paused={paused} />}
              onClick={togglePause}
            >
              {paused ? 'Retomar' : 'Pausar'}
            </Button>
            <Button
              variant="secondary"
              className="px-3 py-[7px]"
              iconStart={<CopyIcon />}
              onClick={() => void copy()}
            >
              {copied ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-log-bg">
        <div className="flex items-center gap-2 border-b border-surface-3 px-3.5 py-[9px] text-[12.5px] font-medium text-text-soft">
          <span
            aria-hidden
            className={cn(
              'size-2 rounded-full',
              paused
                ? 'bg-text-muted'
                : 'animate-dz-pulse bg-state-on [animation-duration:1.6s] motion-reduce:animate-none',
            )}
          />
          {paused ? 'Pausado · a leitura continua por trás' : 'Ao vivo'}
          <span className="ml-auto font-mono text-xs font-normal text-text-muted">{FILE_NAME}</span>
        </div>
        <div
          ref={box}
          role="log"
          aria-live="polite"
          aria-label="Linhas do log"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard users scroll the log with the arrow keys
          tabIndex={0}
          className="flex-1 overflow-y-auto py-2.5 font-mono text-[12.5px] leading-[1.7] [scrollbar-width:thin]"
        >
          {isError && (
            <EmptyState
              className="mx-3.5 font-sans"
              headingAs="h2"
              title="Não foi possível ler o log"
              description="Não deu para ler o log do servidor agora. Tente de novo em instantes."
              actions={
                <Button
                  variant="secondary"
                  onClick={() => {
                    void refetch();
                  }}
                >
                  Tentar de novo
                </Button>
              }
            />
          )}
          {!lines && !isError && (
            <div role="status" aria-label="Carregando o log" className="flex flex-col gap-2 px-3.5">
              {[72, 48, 64, 40, 80, 56].map((width) => (
                <Skeleton key={width} className="h-3.5" style={{ width: `${width}%` }} />
              ))}
            </div>
          )}
          {shown?.map((line) => (
            <LogLineRow key={line.id} line={line} />
          ))}
          {shown?.length === 0 && (
            <p className="px-3.5 font-sans text-[13px] text-text-muted">
              Nenhuma linha neste nível.
            </p>
          )}
        </div>
        {paused && (
          <button
            type="button"
            onClick={togglePause}
            className="cursor-pointer border-t border-surface-3 bg-surface-2 p-[9px] text-[12.5px] font-medium"
          >
            {newCount === 1 ? '1 linha nova' : `${newCount} linhas novas`} desde a pausa · Retomar
          </button>
        )}
      </div>
      {ScenarioPicker && (
        <Suspense fallback={null}>
          <ScenarioPicker />
        </Suspense>
      )}
    </div>
  );
}
