import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, MouseEvent } from 'react';

import { cn } from '@/shared/utils/cn';

import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap',
    'transition-colors [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
    'disabled:pointer-events-none disabled:opacity-50',
    'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-accent-solid text-accent-solid-fg hover:bg-accent-solid/90',
        secondary: 'border bg-surface-3 text-text-1 hover:bg-surface-2',
        destructive: 'bg-state-failed text-accent-solid-fg hover:bg-state-failed/90',
        ghost: 'text-text-1 hover:bg-surface-3',
      },
      size: {
        sm: 'h-8 px-3 text-sm',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-base',
        icon: 'size-10',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    // Makes the button unavailable but still reachable by keyboard, with the reason in a tooltip.
    disabledReason?: string;
  };

function Button({
  className,
  variant,
  size,
  type = 'button',
  disabledReason,
  onClick,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);

  if (!disabledReason) {
    return (
      <button data-slot="button" type={type} className={classes} onClick={onClick} {...props} />
    );
  }

  // Unlike `disabled`, aria-disabled keeps the button focusable so the reason can be reached.
  function blockClick(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          data-slot="button"
          type={type}
          className={classes}
          {...props}
          aria-disabled="true"
          onClick={blockClick}
        />
      </TooltipTrigger>
      <TooltipContent>{disabledReason}</TooltipContent>
    </Tooltip>
  );
}

export { Button, buttonVariants };
export type { ButtonProps };
