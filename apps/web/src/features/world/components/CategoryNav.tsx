import { cn } from '@/shared/utils/cn';

interface CategoryNavItem {
  id: string;
  name: string;
  // Unknown while the options are loading.
  count?: number;
  // Some option of the category is not the game's default.
  hasChanged: boolean;
  // The filters leave nothing of the category on the screen.
  empty: boolean;
}

interface CategoryNavProps {
  categories: CategoryNavItem[];
  onSelect: (id: string) => void;
}

// The menu of categories (Specs, CategoryNav): jumps within one list where every option stays
// visible.
export function CategoryNav({ categories, onSelect }: CategoryNavProps) {
  return (
    <nav
      aria-label="Categorias"
      className="flex w-[249px] flex-none flex-col gap-px overflow-y-auto border-r border-surface-3 px-2.5 py-3.5 [scrollbar-width:thin]"
    >
      {categories.map(({ id, name, count, hasChanged, empty }) => (
        <button
          key={id}
          type="button"
          onClick={() => {
            onSelect(id);
          }}
          className={cn(
            'flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-[7px] text-left text-[13px] font-medium hover:bg-surface-2 hover:text-text',
            empty ? 'text-text-subtle' : 'text-text-soft',
          )}
        >
          <span className="min-w-0 flex-1">{name}</span>
          {hasChanged && (
            <span
              role="img"
              aria-label="tem alteradas"
              className="size-1.5 rounded-full bg-mark-changed"
            />
          )}
          {count !== undefined && (
            <span className="font-mono text-[11.5px] font-normal text-text-faint">{count}</span>
          )}
        </button>
      ))}
    </nav>
  );
}

export type { CategoryNavItem };
