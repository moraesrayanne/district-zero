import { Link, useRouter } from '@tanstack/react-router';
import { History, LayoutDashboard, Puzzle, UserRound } from 'lucide-react';

import { useIsMobile } from '@/shared/hooks/useIsMobile';

import { APP_NAME } from './page-titles';

const NAV_ITEMS = [
  { to: '/', icon: LayoutDashboard },
  { to: '/mods', icon: Puzzle },
  { to: '/activity', icon: History },
  { to: '/account', icon: UserRound },
] as const;

// Labels and the desktop-only flag come from each route's staticData, so they live in one place.
// Below 768 px the desktop-only areas are left out of the menu (and of the accessibility tree).
export function SideNav() {
  const router = useRouter();
  const isMobile = useIsMobile();

  return (
    <nav
      aria-label="Principal"
      className="flex items-center justify-between gap-card border-b border-line bg-surface-1 p-card md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:justify-start md:border-r md:border-b-0"
    >
      <p className="px-2 font-semibold">{APP_NAME}</p>
      <ul className="flex gap-1 md:flex-col">
        {NAV_ITEMS.map(({ to, icon: Icon }) => {
          const data = router.routesByPath[to].options.staticData;
          if (isMobile && data?.desktopOnly) return null;
          return (
            <li key={to}>
              <Link
                to={to}
                activeOptions={{ exact: to === '/' }}
                className="flex items-center gap-2 rounded-md px-3 py-2 text-text-2 hover:bg-surface-2 hover:text-text-1 aria-[current=page]:bg-surface-3 aria-[current=page]:text-text-1"
              >
                <Icon />
                {data?.title}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
