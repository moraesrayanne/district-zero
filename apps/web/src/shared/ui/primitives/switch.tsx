import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

interface SwitchLabels {
  on: string;
  off: string;
}

// The state is also written beside the track ("Sim" / "Não"), so it never rests on the color of
// the knob alone. Pass `labels={null}` where the surrounding text already says it.
function Switch({
  className,
  labels = { on: 'Sim', off: 'Não' },
  labelPlacement = 'start',
  ...props
}: ComponentProps<typeof SwitchPrimitive.Root> & {
  labels?: SwitchLabels | null;
  // Before the track, except on the Mundo rows, where the design puts the text after it.
  labelPlacement?: 'start' | 'end';
}) {
  const text = labels && (
    <span aria-hidden>
      <span className="group-data-[state=checked]:hidden">{labels.off}</span>
      <span className="hidden group-data-[state=checked]:inline">{labels.on}</span>
    </span>
  );

  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'group inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-pill p-0.5 text-[12.5px] text-text-muted',
        'unavailable:cursor-not-allowed disabled:opacity-60',
        className,
      )}
      {...props}
    >
      {labelPlacement === 'start' && text}
      <span className="relative block h-5 w-[34px] rounded-[10px] bg-border-strong transition-colors group-data-[state=checked]:bg-primary">
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className="pointer-events-none absolute top-0.5 left-0.5 block size-4 rounded-full bg-text-muted transition-transform duration-200 group-data-[state=checked]:translate-x-4 group-data-[state=checked]:bg-bg"
        />
      </span>
      {labelPlacement === 'end' && text}
    </SwitchPrimitive.Root>
  );
}

export { Switch };
export type { SwitchLabels };
