import { Link, type LinkProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

const ITEM_CLASSES =
  'flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13.5px] font-medium text-text-muted transition-colors';

interface NavItemProps {
  icon: ReactNode;
  label: string;
  to?: LinkProps['to'];
  // The mark of "alterado": how many pending changes the area holds.
  badge?: number;
}

// An item of the side menu. Without `to` it is an area of a later phase: it shows, but leads
// nowhere yet.
function NavItem({ icon, label, to, badge }: NavItemProps) {
  const content = (
    <>
      {icon}
      {label}
      {badge !== undefined && badge > 0 && (
        <span className="ml-auto font-mono text-[11px] font-medium text-mark-changed">
          <span className="sr-only">, </span>
          {badge}
          <span className="sr-only">
            {badge === 1 ? ' mudança pendente' : ' mudanças pendentes'}
          </span>
        </span>
      )}
    </>
  );

  if (!to) {
    return (
      <span aria-disabled="true" className={cn(ITEM_CLASSES, 'cursor-default')}>
        {content}
      </span>
    );
  }

  return (
    <Link
      to={to}
      activeOptions={{ exact: to === '/' }}
      className={cn(
        ITEM_CLASSES,
        'hover:bg-hover hover:text-text aria-[current=page]:bg-surface-3 aria-[current=page]:text-text',
      )}
    >
      {content}
    </Link>
  );
}

export { NavItem };
export type { NavItemProps };
