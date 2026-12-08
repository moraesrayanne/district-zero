import type { ComponentProps } from 'react';

import type { ActivityKind } from '../types';

type SvgProps = Omit<ComponentProps<'svg'>, 'children'>;

// Paths copied from DZ Atividade: the mark of each kind of action, on the corner of the avatar.
const KIND_PATHS: Record<ActivityKind | 'failed', string> = {
  power: 'M8 2v6M4.5 4.5a5 5 0 1 0 7 0',
  mod: 'M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6',
  world: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM2 8h12',
  backup: 'M3 4h10v3H3zM3 9h10v3H3z',
  failed: 'M8 4v5M8 12v.2',
};

export function KindIcon({ kind, ...props }: SvgProps & { kind: ActivityKind | 'failed' }) {
  return (
    <svg
      aria-hidden="true"
      width="9"
      height="9"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d={KIND_PATHS[kind]} />
    </svg>
  );
}

// The avatar of the automatic actions.
export function GearIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      {...props}
    >
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" />
    </svg>
  );
}

export function CalendarIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      {...props}
    >
      <rect x="2" y="3" width="12" height="11" rx="1.5" />
      <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
    </svg>
  );
}

export function SmallChevronIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="10"
      height="10"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      {...props}
    >
      <path d="M3 4.5l3 3 3-3" />
    </svg>
  );
}
