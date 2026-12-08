import type { ServerStatus } from '@dz/shared';
import type { ComponentProps } from 'react';

// The icons are copied from the design files (docs/design), path by path: the menu icons from
// DZ Sidebar, the state icons from the Design System, the logo from every screen header.

type SvgProps = Omit<ComponentProps<'svg'>, 'children'>;

export function Logo({ size = 24, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="block flex-none"
      {...props}
    >
      <path d="M7.2 1h9.6L23 7.2v9.6L16.8 23H7.2L1 16.8V7.2z" fill="var(--dz-accent)" />
      <path
        d="M7.3 7.4h9.4L7.3 16.6h9.4"
        fill="none"
        stroke="var(--dz-logo-fg)"
        strokeWidth="2.6"
        strokeLinejoin="miter"
        strokeLinecap="square"
      />
      <path
        d="M5.2 12h3.2M15.6 12h3.2"
        stroke="var(--dz-logo-fg)"
        strokeWidth="1.4"
        strokeLinecap="butt"
      />
    </svg>
  );
}

const NAV_ICON_PATHS = {
  painel: 'M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5h-4.5zM9 9h4.5v4.5H9z',
  mods: 'M2 4.5L8 2l6 2.5v7L8 14l-6-2.5zM2 4.5L8 7l6-2.5M8 7v7',
  mundo:
    'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM2 8h12M8 2c2.6 2.6 2.6 9.4 0 12M8 2c-2.6 2.6-2.6 9.4 0 12',
  atividade: 'M1.5 8h3l2-5 3 10 2-5h3',
  backups: 'M2.5 3h11v4h-11zM2.5 9h11v4h-11zM5 5h.01M5 11h.01',
  log: 'M3 4l3 3-3 3M8 11h5',
} as const;

export type NavIconName = keyof typeof NAV_ICON_PATHS;

export function NavIcon({ name, ...props }: SvgProps & { name: NavIconName }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="flex-none"
      {...props}
    >
      <path d={NAV_ICON_PATHS[name]} />
    </svg>
  );
}

export function SignOutIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11l3-3-3-3M13.5 8H6" />
    </svg>
  );
}

export function MonitorIcon({ size = 24, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      {...props}
    >
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M8.5 20h7M12 16.5V20" />
    </svg>
  );
}

// The 20 px marks that sit in the boxed icon of a notice screen (DZ Login: expired and locked).
export function NoticeClockIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM10 6.5V10l2.5 1.5" />
    </svg>
  );
}

export function NoticeLockIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M5 9V7a5 5 0 0 1 10 0v2M4 9h12v8H4zM10 12.5v1.5" />
    </svg>
  );
}

// A filled circle with a mark inside: the error and success marks of fields, toasts and logs.
export function ErrorMarkIcon({ size = 14, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      className="flex-none"
      {...props}
    >
      <circle cx="7" cy="7" r="6" fill="var(--dz-danger)" />
      <path d="M7 3.8v3.6M7 9.6v.4" stroke="var(--dz-bg)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function CheckMarkIcon({ size = 16, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className="flex-none"
      {...props}
    >
      <circle cx="8" cy="8" r="7" fill="var(--dz-state-on)" />
      <path d="M4.8 8.2l2 2 4-4.3" fill="none" stroke="var(--dz-bg)" strokeWidth="1.7" />
    </svg>
  );
}

export function ToastErrorIcon({ size = 16, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className="flex-none"
      {...props}
    >
      <circle cx="8" cy="8" r="7" fill="var(--dz-danger)" />
      <path d="M8 4.5v4M8 11v.3" stroke="var(--dz-bg)" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function ChevronDownIcon(props: SvgProps) {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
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

export function CloseIcon({ size = 14, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      {...props}
    >
      <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
    </svg>
  );
}

export function TriangleAlertIcon({ size = 20, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      className="flex-none"
      {...props}
    >
      <path d="M10 2l8.5 15h-17z" fill="var(--dz-danger)" />
      <path
        d="M10 8v4M10 14.3v.2"
        stroke="var(--dz-danger-bg)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WifiOffIcon({ size = 18, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      stroke="var(--dz-mark-caution)"
      strokeWidth="1.5"
      strokeLinecap="round"
      className="flex-none"
      {...props}
    >
      <path d="M1.5 1.5l15 15M4 9.5a7 7 0 0 1 3-1.8M11.5 7.9a7 7 0 0 1 2.5 1.6M6.5 12a3.5 3.5 0 0 1 5 0M9 15h.01" />
    </svg>
  );
}

export function InfoCircleIcon({ size = 18, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      stroke="var(--dz-mark-changed)"
      strokeWidth="1.6"
      strokeLinecap="round"
      className="flex-none"
      {...props}
    >
      <circle cx="9" cy="9" r="7" />
      <path d="M9 5v4.5M9 12.3v.2" />
    </svg>
  );
}

export function SwapIcon({ size = 18, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      stroke="var(--dz-mark-changed)"
      strokeWidth="1.5"
      className="flex-none"
      {...props}
    >
      <path d="M3 6h9l-3-3M15 12H6l3 3" />
    </svg>
  );
}

// The marks of the server states, 10 x 10 (11 or 12 on the larger badges). The shape says what
// the color says: an empty ring is off, a half circle is a transition, a cross is a failure.
function StatusMarkShapes({ status }: { status: ServerStatus }) {
  switch (status) {
    case 'off':
      return (
        <circle cx="5" cy="5" r="3.6" fill="none" stroke="var(--dz-state-off)" strokeWidth="1.6" />
      );
    case 'updating':
      return (
        <path
          d="M5 1v7M2 5.5l3 3 3-3"
          fill="none"
          stroke="var(--dz-state-updating)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      );
    case 'starting':
      return (
        <>
          <circle
            cx="5"
            cy="5"
            r="3.6"
            fill="none"
            stroke="var(--dz-state-transition)"
            strokeWidth="1.6"
          />
          <path d="M5 1.4a3.6 3.6 0 0 1 0 7.2z" fill="var(--dz-state-transition)" />
        </>
      );
    case 'on':
      return <circle cx="5" cy="5" r="4" fill="var(--dz-state-on)" />;
    case 'stopping':
      return (
        <>
          <circle
            cx="5"
            cy="5"
            r="3.6"
            fill="none"
            stroke="var(--dz-state-transition)"
            strokeWidth="1.6"
          />
          <path d="M5 1.4a3.6 3.6 0 0 0 0 7.2z" fill="var(--dz-state-transition)" />
        </>
      );
    case 'failed':
      return (
        <path
          d="M2 2l6 6M8 2l-6 6"
          fill="none"
          stroke="var(--dz-state-fault)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      );
    case 'problem':
      return <path d="M5 1L9.5 9H.5z" fill="var(--dz-state-fault)" />;
    case 'offline':
      return (
        <path
          d="M1 1l8 8M2.5 5.5a3.5 3.5 0 0 1 5 0"
          fill="none"
          stroke="var(--dz-state-off)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      );
  }
}

export function StatusMark({
  status,
  size = 10,
  ...props
}: SvgProps & { status: ServerStatus; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 10 10"
      className="flex-none"
      {...props}
    >
      <StatusMarkShapes status={status} />
    </svg>
  );
}

const POWER_PATH = 'M8 1.5v6M4.5 3.8a5.5 5.5 0 1 0 7 0';
const RESTART_PATH = 'M13.5 8a5.5 5.5 0 1 1-1.8-4.1M13.5 2v3.2h-3.2';

// The glyphs of the power buttons. "Ligar" and "Desligar" share the power symbol, as in the design.
export function PowerIcon({
  size = 14,
  strokeWidth = 1.7,
  ...props
}: SvgProps & { size?: number; strokeWidth?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-none"
      {...props}
    >
      <path d={POWER_PATH} />
    </svg>
  );
}

export function RestartIcon({ size = 14, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-none"
      {...props}
    >
      <path d={RESTART_PATH} />
    </svg>
  );
}

// A finished step: a filled disc in the color of the tone with a check cut out of it.
export function StepDoneIcon({
  size = 14,
  color,
  ...props
}: SvgProps & { size?: number; color: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      className="flex-none"
      {...props}
    >
      <circle cx="7" cy="7" r="6" fill={color} />
      <path d="M4.3 7.2l1.8 1.8 3.6-3.8" fill="none" stroke="var(--dz-bg)" strokeWidth="1.6" />
    </svg>
  );
}

// A step that has not started: an empty ring.
export function StepTodoIcon({ size = 14, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      className="flex-none"
      {...props}
    >
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--dz-text-subtle)" strokeWidth="1.4" />
    </svg>
  );
}

export function ChevronToggleIcon({ open, ...props }: SvgProps & { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="var(--dz-pending-text)"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d={open ? 'M3.5 8.75L7 5.25l3.5 3.5' : 'M3.5 5.25L7 8.75l3.5-3.5'} />
    </svg>
  );
}

export function CheckRingIcon({ size = 16, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="var(--dz-text-muted)"
      strokeWidth="1.5"
      className="flex-none"
      {...props}
    >
      <circle cx="8" cy="8" r="6.5" />
      <path d="M5.2 8.2l1.9 1.9 3.8-4" />
    </svg>
  );
}

export function ClockIcon({ size = 14, ...props }: SvgProps & { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="var(--dz-text-muted)"
      strokeWidth="1.5"
      className="flex-none"
      {...props}
    >
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 4.5V8l2.5 1.5" />
    </svg>
  );
}

// A small spinner for "waiting for something outside the screen" lines (not the button loading).
export function WaitSpinner({ size = 10 }: { size?: number }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="box-content animate-dz-spin rounded-full border-2 border-text-muted border-r-transparent [animation-duration:1s] motion-reduce:animate-none"
    />
  );
}

// The icons of the Mods and Mundo screens, path by path from DZ Mods and DZ Mundo.
type StrokeIconProps = SvgProps & { size?: number };

function StrokeIcon({
  size,
  box,
  weight,
  d,
  ...props
}: StrokeIconProps & { box: number; weight: number; d: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      className="flex-none"
      {...props}
    >
      <path d={d} />
    </svg>
  );
}

export function SearchIcon({ size = 15, ...props }: StrokeIconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      className="flex-none"
      {...props}
    >
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5L14 14" />
    </svg>
  );
}

export function PlusIcon({ size = 14, ...props }: StrokeIconProps) {
  return <StrokeIcon size={size} box={16} weight={1.6} d="M8 3v10M3 8h10" {...props} />;
}

export function LockIcon({ size = 13, ...props }: StrokeIconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="flex-none"
      {...props}
    >
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

// "Não recomendado": a neutral octagon, never the red of an error.
export function OctagonIcon({ size = 11, ...props }: StrokeIconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      className="flex-none"
      {...props}
    >
      <path d="M3.5 1h5L11 3.5v5L8.5 11h-5L1 8.5v-5z" strokeWidth="1.2" />
      <path d="M6 3.5v3M6 8.3v.2" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function ExternalLinkIcon({ size = 11, ...props }: StrokeIconProps) {
  return (
    <StrokeIcon
      size={size}
      box={12}
      weight={1.4}
      d="M5 2H2v8h8V7M7 2h3v3M10 2L5.5 6.5"
      {...props}
    />
  );
}

export function CheckIcon({ size = 12, ...props }: StrokeIconProps) {
  return <StrokeIcon size={size} box={12} weight={1.6} d="M2.5 6.2l2.3 2.3 4.7-5" {...props} />;
}

export function LinkIcon({ size = 12, ...props }: StrokeIconProps) {
  return (
    <StrokeIcon
      size={size}
      box={12}
      weight={1.4}
      d="M5 7a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.6.6M7 5a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 5 10.5l.6-.6"
      {...props}
    />
  );
}

export function RestoreIcon({ size = 12, ...props }: StrokeIconProps) {
  return (
    <StrokeIcon
      size={size}
      box={16}
      weight={1.6}
      d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1M2.5 2v3.2h3.2"
      {...props}
    />
  );
}

export function CloudOffIcon({ size = 20, ...props }: StrokeIconProps) {
  return (
    <StrokeIcon
      size={size}
      box={20}
      weight={1.6}
      d="M2 2l16 16M6 15h8a3.5 3.5 0 0 0 1.4-6.7M11.5 5.2A5 5 0 0 0 5.1 8.6 3.3 3.3 0 0 0 6 15"
      {...props}
    />
  );
}

export function DownloadIcon({ size = 12, ...props }: StrokeIconProps) {
  return (
    <StrokeIcon
      size={size}
      box={12}
      weight={1.4}
      d="M6 1.5v6M3.3 5l2.7 2.7L8.7 5M2 10.5h8"
      {...props}
    />
  );
}

// A small filled triangle: a mod that failed to load, a mod that stops loading.
export function TriangleMarkIcon({ size = 12, ...props }: StrokeIconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 12 12"
      className="flex-none"
      {...props}
    >
      <path d="M6 1l5 9H1z" fill="var(--dz-state-fault)" />
    </svg>
  );
}

// A filled circle with a check: loaded, dependency satisfied.
export function OkMarkIcon({ size = 12, ...props }: StrokeIconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 12 12"
      className="flex-none"
      {...props}
    >
      <circle cx="6" cy="6" r="5" fill="var(--dz-state-on)" />
      <path d="M3.6 6.1l1.6 1.6 3-3.2" fill="none" stroke="var(--dz-bg)" strokeWidth="1.4" />
    </svg>
  );
}
