import { Link, useRouter } from '@tanstack/react-router';

import { useLogout, useSessionUser } from '@/features/auth';
import { usePendingCount } from '@/features/dashboard';
import { Logo, NavIcon, SignOutIcon, type NavIconName } from '@/shared/ui/icons';

import { isScreenOpen, type GatedScreen } from '../features';

import { NavItem } from './NavItem';
import { APP_NAME } from './page-titles';

interface NavEntry {
  to: '/' | '/mods' | '/world' | '/activity';
  icon: NavIconName;
  // A screen outside the first version: while it is closed it moves to "Em breve".
  screen?: GatedScreen;
}

const NAV_ITEMS: readonly NavEntry[] = [
  { to: '/', icon: 'painel' },
  { to: '/mods', icon: 'mods', screen: 'mods' },
  { to: '/world', icon: 'mundo', screen: 'world' },
  { to: '/activity', icon: 'atividade' },
];

function isOpen({ screen }: NavEntry): boolean {
  return !screen || isScreenOpen(screen);
}

// Areas of a later phase (E12 and E13): they show in the menu but do not open yet. The screens
// outside the first version join them while they are closed (app/features.ts).
const LATER_ITEMS = [
  { label: 'Backups', icon: 'backups' },
  { label: 'Log', icon: 'log' },
] as const satisfies readonly { label: string; icon: NavIconName }[];

// 212 px, as in DZ Sidebar. The labels come from each route's staticData, so they live in one
// place. The phone has no menu: its header (MobileHeader) takes its place.
export function SideNav() {
  const router = useRouter();
  const user = useSessionUser();
  const { signOut, isSigningOut } = useLogout();
  const pendingCount = usePendingCount();
  const labelOf = (to: NavEntry['to']) => router.routesByPath[to].options.staticData?.title ?? '';

  return (
    <aside className="sticky top-0 flex h-dvh w-[212px] flex-none flex-col gap-[3px] border-r border-border bg-surface-1 px-3 py-[18px]">
      <div className="flex items-center gap-[9px] px-2 pt-0.5 pb-[18px]">
        <Logo />
        <p className="text-[15px] font-semibold tracking-[-0.01em]">{APP_NAME}</p>
      </div>

      <nav aria-label="Principal" className="flex flex-col gap-[3px]">
        <ul className="contents">
          {NAV_ITEMS.filter(isOpen).map(({ to, icon }) => (
            <li key={to}>
              <NavItem
                to={to}
                icon={<NavIcon name={icon} />}
                label={labelOf(to)}
                // Pending changes are waiting on the world options and the mods; the Painel
                // marks them on "Mundo", as DZ Sidebar does.
                badge={to === '/world' ? pendingCount : undefined}
              />
            </li>
          ))}
        </ul>
        <p className="px-2.5 pt-4 pb-1.5 text-[11px] font-medium text-text-faint">Em breve</p>
        <ul className="contents">
          {NAV_ITEMS.filter((entry) => !isOpen(entry)).map(({ to, icon }) => (
            <li key={to}>
              <NavItem icon={<NavIcon name={icon} />} label={labelOf(to)} />
            </li>
          ))}
          {LATER_ITEMS.map(({ label, icon }) => (
            <li key={label}>
              <NavItem icon={<NavIcon name={icon} />} label={label} />
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-auto flex items-center gap-1 border-t border-border pt-2.5">
        <Link
          to="/account"
          title="Minha conta"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[8px] p-2 text-left hover:bg-hover aria-[current=page]:bg-surface-3"
        >
          <span
            aria-hidden
            className="grid size-7 flex-none place-items-center rounded-full bg-avatar text-xs font-semibold"
          >
            {user?.username.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium">{user?.username}</span>
            <span className="block text-[11.5px] text-text-muted">Conta e 2FA</span>
          </span>
        </Link>
        <button
          type="button"
          aria-label="Sair"
          title="Sair"
          disabled={isSigningOut}
          onClick={signOut}
          className="grid size-8 flex-none cursor-pointer place-items-center rounded-[8px] text-text-muted hover:bg-hover hover:text-text"
        >
          <SignOutIcon />
        </button>
      </div>
    </aside>
  );
}
