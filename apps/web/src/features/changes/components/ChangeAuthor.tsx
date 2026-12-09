import type { Author } from '@dz/shared';

import { authorName } from '@/shared/utils/author';

// The gear of the automatic actions, as in the Atividade (a feature does not import another).
function GearMark() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    >
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" />
    </svg>
  );
}

// The name is always written beside the drawing, so the drawing is only a mark: a person is a
// round avatar with the initial and the Sistema is a dashed square.
export function ChangeAuthor({ author }: { author: Author }) {
  const name = authorName(author);

  return (
    <span className="flex items-center gap-2">
      {author.kind === 'user' ? (
        <span
          aria-hidden
          className="grid size-5 flex-none place-items-center rounded-full bg-avatar text-[10px] font-semibold"
        >
          {name.charAt(0).toUpperCase()}
        </span>
      ) : (
        <span
          aria-hidden
          className="grid size-5 flex-none place-items-center rounded-[6px] border border-dashed border-text-subtle text-text-soft"
        >
          <GearMark />
        </span>
      )}
      <b className="font-semibold">{name}</b>
    </span>
  );
}
