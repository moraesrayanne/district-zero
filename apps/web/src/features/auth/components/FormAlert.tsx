import type { ComponentProps } from 'react';

import { ErrorMarkIcon } from '@/shared/ui/icons';

// The error line under a form: icon and text, never only color, announced as soon as it shows.
export function FormAlert({ children, ...props }: Omit<ComponentProps<'p'>, 'role'>) {
  return (
    <p
      role="alert"
      className="flex items-center gap-[7px] text-[13px] font-medium text-state-fault-fg"
      {...props}
    >
      <ErrorMarkIcon size={14} />
      {children}
    </p>
  );
}
