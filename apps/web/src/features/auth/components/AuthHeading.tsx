import { NoticeClockIcon, NoticeLockIcon } from '@/shared/ui/icons';
import { PageTitle } from '@/shared/ui/PageTitle';
import { cn } from '@/shared/utils/cn';

type NoticeIcon = 'clock' | 'lock';

interface AuthHeadingProps {
  title: string;
  description?: string;
  // The boxed mark of the notice screens: a clock for the expired session, a lock for the lock.
  icon?: NoticeIcon;
}

const ICON_BOX: Record<NoticeIcon, string> = {
  clock: 'border-border-strong bg-surface-2 text-text',
  lock: 'border-danger/30 bg-danger/10 text-state-fault-fg',
};

// The title block of every login screen: optional icon, the h1 and one line under it.
export function AuthHeading({ title, description, icon }: AuthHeadingProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {icon && (
        <span
          // 44 px plus the border: the design's box is content-box, so it renders 46 px wide.
          className={cn(
            'mb-2 grid size-[46px] place-items-center rounded-[12px] border',
            ICON_BOX[icon],
          )}
        >
          {icon === 'clock' ? <NoticeClockIcon /> : <NoticeLockIcon />}
        </span>
      )}
      <PageTitle className="text-2xl leading-[1.2]">{title}</PageTitle>
      {description && <p className="text-sm leading-[1.55] text-text-muted">{description}</p>}
    </div>
  );
}
