import type { ActivityAuthor } from '@dz/shared';

import { cn } from '@/shared/utils/cn';

import type { ActivityKind } from '../types';

import { GearIcon, KindIcon } from './icons';

const BADGE_COLOR: Record<ActivityKind | 'failed', string> = {
  power: 'bg-text text-bg',
  mod: 'bg-avatar text-text',
  world: 'bg-mark-changed text-bg',
  backup: 'bg-avatar text-text',
  failed: 'bg-danger text-danger-solid-fg',
};

interface AuthorAvatarProps {
  author: ActivityAuthor;
  kind?: ActivityKind | undefined;
  failed?: boolean | undefined;
}

// The name of the author is always written beside it, so the drawing is only a mark: a person
// is a round avatar with the initial, the Sistema is square and dashed with a gear, and a user
// that no longer exists is a neutral round one.
export function AuthorAvatar({ author, kind, failed }: AuthorAvatarProps) {
  const badge = failed ? 'failed' : kind;

  return (
    <span
      aria-hidden
      className="relative size-[30px]"
      data-slot="author-avatar"
      data-kind={author.kind}
    >
      {author.kind === 'system' ? (
        <span className="grid size-[30px] place-items-center rounded-[8px] border border-dashed border-text-subtle text-text-soft">
          <GearIcon />
        </span>
      ) : (
        <span
          className={cn(
            'grid size-[30px] place-items-center rounded-full text-xs font-semibold',
            author.kind === 'user' ? 'bg-avatar' : 'bg-surface-3 text-text-muted',
          )}
        >
          {author.kind === 'user' ? author.name.charAt(0).toUpperCase() : '?'}
        </span>
      )}
      {badge && (
        <span
          className={cn(
            'absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full border-2 border-bg',
            BADGE_COLOR[badge],
          )}
        >
          <KindIcon kind={badge} />
        </span>
      )}
    </span>
  );
}
