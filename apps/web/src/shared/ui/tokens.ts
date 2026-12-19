import { DESKTOP_MIN_WIDTH_PX } from './breakpoint';

// The tokens of theme.css as values for code that cannot use a class (inline styles, SVG, charts).
// The shape is the one in section 2 of the Specs.
export const tokens = {
  color: {
    bg: 'var(--dz-bg)',
    surface: { 1: 'var(--dz-surface-1)', 2: 'var(--dz-surface-2)', 3: 'var(--dz-surface-3)' },
    border: { default: 'var(--dz-border)', strong: 'var(--dz-border-strong)' },
    text: {
      default: 'var(--dz-text)',
      muted: 'var(--dz-text-muted)',
      subtle: 'var(--dz-text-subtle)',
    },
    state: {
      off: 'var(--dz-state-off)',
      updating: 'var(--dz-state-updating)',
      transition: 'var(--dz-state-transition)',
      on: 'var(--dz-state-on)',
      fault: 'var(--dz-state-fault)',
    },
    mark: {
      changed: 'var(--dz-mark-changed)',
      caution: 'var(--dz-mark-caution)',
      locked: 'var(--dz-mark-locked)',
    },
    danger: 'var(--dz-danger)',
  },
  space: { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48 },
  radius: { xs: 4, sm: 7, md: 10, lg: 12, xl: 16, pill: 999 },
  duration: { fast: 120, base: 200, slow: 320 },
  // Up to 767 px is a phone; 768 px and above (tablets included) is a computer.
  breakpoint: { mobileMax: DESKTOP_MIN_WIDTH_PX - 1 },
} as const satisfies Record<string, unknown>;
