import { cva } from 'class-variance-authority';

// Apart from button.tsx so a link styled as a button does not load the tooltip with it.
export const buttonVariants = cva(
  [
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap',
    'transition-colors [&_svg]:pointer-events-none [&_svg]:shrink-0',
    'unavailable:cursor-not-allowed unavailable:text-text-subtle',
  ],
  {
    variants: {
      variant: {
        primary:
          'bg-primary font-semibold text-primary-foreground available:hover:bg-white unavailable:bg-border',
        secondary:
          'border border-border-strong font-medium available:hover:border-border-hover available:hover:bg-surface-3 unavailable:border-border',
        ghost: 'font-medium text-text-soft available:hover:bg-surface-3 available:hover:text-text',
        danger:
          'bg-danger/12 font-semibold text-state-fault-fg available:hover:bg-danger/20 available:hover:text-danger-hover-fg unavailable:bg-surface-3',
      },
      size: {
        sm: 'rounded-sm px-3 py-[7px] text-[13px]',
        md: 'rounded-[8px] px-3.5 py-2 text-[13px]',
        lg: 'h-[52px] gap-[9px] rounded-[14px] px-6 text-base [&_svg]:size-[17px]',
      },
    },
    compoundVariants: [{ variant: 'ghost', size: 'md', className: 'px-2.5' }],
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
