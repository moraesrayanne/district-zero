import type { ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

import { DASHBOARD_MOCK } from '../config';
import { formatPlayTime, isLive, type PanelLayout } from '../format';
import type { DashboardSnapshot } from '../types';

function Avatar({ name, className }: { name: string; className: string }) {
  return (
    <span
      aria-hidden
      className={cn('grid flex-none place-items-center rounded-full bg-avatar', className)}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function emptyTitle(status: DashboardSnapshot['status']): string {
  if (status === 'off' || status === 'failed') return 'Servidor desligado';
  if (status === 'offline') return 'Indisponível';
  if (status === 'starting' || status === 'updating') return 'Aguardando ligar';
  return 'Ninguém online';
}

function emptyHint(status: DashboardSnapshot['status']): string {
  if (status === 'off') return 'Ligue o servidor para alguém entrar.';
  if (status === 'offline') return 'Sem comunicação com o servidor.';
  if (status === 'on') return 'Quem entrar aparece aqui.';
  return '';
}

interface PlayersCardProps {
  snapshot: DashboardSnapshot;
  layout: PanelLayout;
  // On the phone the auto-shutdown summary closes this card.
  footer?: ReactNode;
}

// "Jogadores online": only a server that is powered on has players, so every other state shows
// why the list is empty instead of an empty list.
export function PlayersCard({ snapshot, layout, footer }: PlayersCardProps) {
  const mobile = layout === 'mobile';
  const players = isLive(snapshot.status) ? snapshot.players : [];
  const count = (
    <span className="font-mono text-text">
      {players.length}
      {DASHBOARD_MOCK && ` / ${snapshot.maxPlayers}`}
    </span>
  );

  if (mobile) {
    return (
      <section
        aria-labelledby="players-card-title"
        className="rounded-[14px] border border-border bg-surface-2 px-4 py-3.5"
      >
        <div className="flex justify-between text-[13px] font-medium text-text-muted">
          <h2 id="players-card-title" className="font-medium">
            Jogadores online
          </h2>
          {count}
        </div>
        {players.length > 0 ? (
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {players.map((player) => (
              <li
                key={player.name}
                className="flex items-center gap-[7px] rounded-pill bg-surface-3 py-[5px] pr-2.5 pl-[5px] text-sm font-medium"
              >
                <Avatar name={player.name} className="size-[22px] text-[11px]" />
                {player.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-text-soft">
            {isLive(snapshot.status) ? 'Ninguém online agora.' : 'Servidor desligado.'}
          </p>
        )}
        {footer && <div className="mt-3 border-t border-border pt-3">{footer}</div>}
      </section>
    );
  }

  const hint = emptyHint(snapshot.status);

  return (
    <section
      aria-labelledby="players-card-title"
      className="rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
    >
      <div className="flex justify-between text-[12.5px] font-medium text-text-muted">
        <h2 id="players-card-title" className="font-medium">
          Jogadores online
        </h2>
        {count}
      </div>
      {players.length > 0 ? (
        <ul className="mt-3 flex flex-col gap-2 text-[13.5px] font-medium">
          {players.map((player) => (
            <li key={player.name} className="flex items-center gap-2">
              <Avatar name={player.name} className="size-[22px] text-[11px]" />
              {player.name}
              <span className="ml-auto font-mono text-xs font-normal text-text-muted">
                {formatPlayTime(player.joinedAt, snapshot.now)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="mt-3.5 text-sm font-medium">{emptyTitle(snapshot.status)}</p>
          {hint && <p className="mt-0.5 text-[12.5px] leading-normal text-text-muted">{hint}</p>}
        </>
      )}
    </section>
  );
}
