import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors',
        'data-[state=checked]:border-accent-solid data-[state=checked]:bg-accent-solid data-[state=unchecked]:bg-surface-3',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4 translate-x-1 rounded-full bg-text-1 transition-transform data-[state=checked]:translate-x-6 data-[state=checked]:bg-accent-solid-fg"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
