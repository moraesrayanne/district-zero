import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps, MouseEvent, ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

import { buttonVariants } from './button-variants';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    // Shows the spinner and blocks the click; the label says what is happening ("Salvando").
    loading?: boolean;
    iconStart?: ReactNode;
    // Makes the button unavailable but still reachable by keyboard, with the reason in a tooltip.
    disabledReason?: string;
  };

function blockClick(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

function Spinner() {
  return (
    <span
      aria-hidden
      className="size-3 animate-dz-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
    />
  );
}

function Button({
  className,
  variant,
  size,
  type = 'button',
  loading = false,
  iconStart,
  disabledReason,
  onClick,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  const content = (
    <>
      {loading ? <Spinner /> : iconStart}
      {children}
    </>
  );
  const ariaDisabled = props['aria-disabled'] === true || props['aria-disabled'] === 'true';

  if (!disabledReason) {
    return (
      <button
        data-slot="button"
        type={type}
        className={classes}
        aria-busy={loading || undefined}
        {...props}
        aria-disabled={loading || ariaDisabled || undefined}
        onClick={loading || ariaDisabled ? blockClick : onClick}
      >
        {content}
      </button>
    );
  }

  // Unlike `disabled`, aria-disabled keeps the button focusable so the reason can be reached.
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
        >
          {content}
        </button>
      </TooltipTrigger>
      <TooltipContent>{disabledReason}</TooltipContent>
    </Tooltip>
  );
}

export { Button };
export type { ButtonProps };
