import { Link } from '@tanstack/react-router';

import { NavIcon } from '@/shared/ui/icons';
import { formatRelative } from '@/shared/utils/datetime';

import type { DashboardSnapshot } from '../types';

interface Shortcut {
  to: '/mods' | '/world' | '/activity';
  icon: 'mods' | 'mundo' | 'atividade';
  title: string;
  sub: string;
}

function shortcutsOf(snapshot: DashboardSnapshot): Shortcut[] {
  const { mods, world, lastActivity, now } = snapshot;
  const download = mods.downloadOnStart ? ` · ${mods.downloadOnStart} será baixado ao ligar` : '';

  return [
    { to: '/mods', icon: 'mods', title: 'Mods', sub: `${mods.installed} instalados${download}` },
    {
      to: '/world',
      icon: 'mundo',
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

// Three doors to the other areas, each with the one line that says what is new there.
export function Shortcuts({ snapshot }: { snapshot: DashboardSnapshot }) {
  return (
    <nav aria-label="Atalhos" className="grid grid-cols-3 gap-(--dz-gap)">
      {shortcutsOf(snapshot).map(({ to, icon, title, sub }) => (
        <Link
          key={to}
          to={to}
          className="flex items-center gap-3 rounded-lg border border-border p-(--dz-card-padding) hover:border-border-strong hover:bg-surface-sunken"
        >
          <span className="grid size-[34px] flex-none place-items-center rounded-[8px] bg-surface-3">
            <NavIcon name={icon} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-semibold">{title}</span>
            <span className="block truncate text-[12.5px] text-text-muted">{sub}</span>
          </span>
          <span aria-hidden className="text-text-muted">
            →
          </span>
        </Link>
      ))}
    </nav>
  );
}
