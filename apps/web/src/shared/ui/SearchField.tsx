import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

import { SearchIcon } from './icons';

type SearchFieldProps = Omit<ComponentProps<'input'>, 'type'> & {
  // Where the box takes its width: the Mods search has a minimum, the Mundo one fills the row.
  wrapperClassName?: string;
};

// The search box of Mods and Mundo: a lens, then the text. The label is the aria-label.
function SearchField({ className, wrapperClassName, ...props }: SearchFieldProps) {
  return (
    <div
      className={cn(
        'flex flex-1 items-center gap-2 rounded-[8px] border border-border-strong bg-surface-1 px-3 text-text-muted',
        'focus-within:border-text focus-within:shadow-field-focus',
        wrapperClassName,
      )}
    >
      <SearchIcon />
      <input
        type="search"
        data-slot="search-field"
        autoComplete="off"
        spellCheck={false}
        className={cn(
          'min-w-0 flex-1 bg-transparent py-[9px] text-sm text-text outline-none placeholder:text-text-muted focus-visible:shadow-none disabled:cursor-not-allowed disabled:text-text-subtle [&::-webkit-search-cancel-button]:hidden',
          className,
        )}
        {...props}
      />
    </div>
  );
}

export { SearchField };
export type { SearchFieldProps };
