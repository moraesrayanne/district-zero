import { Link } from '@tanstack/react-router';

import { isScreenOpen, type GatedScreen } from '@/app/features';
import { summarizeActivity, useLatestActivity } from '@/features/activity';
import { NavIcon } from '@/shared/ui/icons';
import { formatRelative } from '@/shared/utils/datetime';

import { DASHBOARD_MOCK } from '../config';
import type { DashboardSnapshot } from '../types';

interface Shortcut {
  to: '/mods' | '/world' | '/activity';
  icon: 'mods' | 'mundo' | 'atividade';
  // The door stays shut while this screen is outside the first version.
  screen?: GatedScreen;
  title: string;
  sub: string;
}

const NO_DATA = '—';

// Mods and Mundo are not connected to the server yet: in the real mode their line is a dash. The
// Atividade line is the newest action the server recorded (`latest`).
function shortcutsOf(snapshot: DashboardSnapshot, latest: string): Shortcut[] {
  if (!DASHBOARD_MOCK) {
    return [
      { to: '/mods', icon: 'mods', screen: 'mods', title: 'Mods', sub: NO_DATA },
      { to: '/world', icon: 'mundo', screen: 'world', title: 'Mundo', sub: NO_DATA },
      { to: '/activity', icon: 'atividade', title: 'Atividade', sub: latest },
    ];
  }
  const { mods, world, lastActivity, now } = snapshot;
  const download = mods.downloadOnStart ? ` · ${mods.downloadOnStart} será baixado ao ligar` : '';

  return [
    {
      to: '/mods',
      icon: 'mods',
      screen: 'mods',
      title: 'Mods',
      sub: `${mods.installed} instalados${download}`,
    },
    {
      to: '/world',
      icon: 'mundo',
      screen: 'world',
      title: 'Mundo',
      sub: `${world.options} opções · ${world.changedFromDefault} alteradas do padrão`,
    },
    {
      to: '/activity',
      icon: 'atividade',
      title: 'Atividade',
      sub: `${lastActivity.summary} · ${formatRelative(lastActivity.at, new Date(now))}`,
    },
  ];
}

const CARD = 'flex items-center gap-3 rounded-lg border border-border p-(--dz-card-padding)';

// Three doors to the other areas, each with the one line that says what is new there.
export function Shortcuts({ snapshot }: { snapshot: DashboardSnapshot }) {
  // The sample mode draws its own line; only the real one asks the server.
  const latest = useLatestActivity(!DASHBOARD_MOCK);
  const latestLine =
    latest.data === undefined
      ? NO_DATA
      : latest.data === null
        ? 'Nenhuma atividade ainda'
        : `${summarizeActivity(latest.data)} · ${formatRelative(latest.data.at)}`;

  return (
    <nav aria-label="Atalhos" className="grid grid-cols-3 gap-(--dz-gap)">
      {shortcutsOf(snapshot, latestLine).map(({ to, icon, screen, title, sub }) => {
        const content = (
          <>
            <span className="grid size-[34px] flex-none place-items-center rounded-[8px] bg-surface-3">
              <NavIcon name={icon} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold">{title}</span>
              <span className="block truncate text-[12.5px] text-text-muted">{sub}</span>
            </span>
          </>
        );

        if (screen && !isScreenOpen(screen)) {
          return (
            <div key={to} aria-disabled="true" className={CARD}>
              {content}
              <span className="text-[11.5px] text-text-faint">Em breve</span>
            </div>
          );
        }

        return (
          <Link
            key={to}
            to={to}
            className={`${CARD} hover:border-border-strong hover:bg-surface-sunken`}
          >
            {content}
            <span aria-hidden className="text-text-muted">
              →
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
