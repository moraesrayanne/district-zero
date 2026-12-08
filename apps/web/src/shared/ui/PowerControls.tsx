import type { ServerStatus } from '@dz/shared';
import { useId, type ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

import { PowerIcon, RestartIcon, WaitSpinner } from './icons';
import { availableActions, blockedText, type BlockedReason } from './power';

type PowerLayout = 'bar' | 'mobile';

interface PowerControlsProps {
  status: ServerStatus;
  // Why every button is unavailable right now; the screen decides, the controls only say it.
  blockedReason?: BlockedReason;
  // The words for the reason, when the screen has better ones than the default of the reason.
  blockedMessage?: string;
  layout: PowerLayout;
  onStart: () => void;
  onRestart: () => void;
  onStop: () => void;
}

interface BarButtonProps extends Omit<ComponentProps<'button'>, 'type'> {
  kind: 'primary' | 'secondary' | 'danger';
  available: boolean;
}

// aria-disabled instead of disabled: the button stays reachable by keyboard and the reason line
// below the group is what the screen reader reads next.
function BarButton({ kind, available, onClick, className, children, ...props }: BarButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={!available || undefined}
      onClick={available ? onClick : undefined}
      className={cn(
        'flex items-center gap-[7px] rounded-sm px-[13px] py-[7px] text-[13px]',
        available ? 'cursor-pointer' : 'cursor-not-allowed text-text-subtle',
        available && kind === 'primary' && 'bg-state-on font-semibold text-state-on-solid-fg',
        available && kind === 'secondary' && 'font-medium text-text',
        available && kind === 'danger' && 'bg-danger/10 font-medium text-state-fault-fg',
        !available && 'font-medium',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

function BarControls({
  status,
  blockedReason,
  blockedMessage,
  onStart,
  onRestart,
  onStop,
}: Omit<PowerControlsProps, 'layout'>) {
  const reasonId = useId();
  const { start, run } = availableActions(status, blockedReason !== undefined);
  const describedBy = blockedReason ? reasonId : undefined;

  return (
    <>
      <div
        role="group"
        aria-label="Energia do servidor"
        className="flex items-center gap-0.5 rounded-md border border-border bg-surface-2 p-[3px]"
      >
        <BarButton
          kind="primary"
          available={start}
          onClick={onStart}
          aria-describedby={describedBy}
        >
          <PowerIcon />
          Ligar
        </BarButton>
        <BarButton
          kind="secondary"
          available={run}
          onClick={onRestart}
          aria-describedby={describedBy}
        >
          <RestartIcon />
          Reiniciar
        </BarButton>
        <BarButton kind="danger" available={run} onClick={onStop} aria-describedby={describedBy}>
          <PowerIcon />
          Desligar
        </BarButton>
      </div>
      {blockedReason && (
        <span id={reasonId} className="flex items-center gap-[7px] text-[12.5px] text-text-soft">
          <WaitSpinner />
          {blockedText(blockedReason, status, blockedMessage)}
        </span>
      )}
    </>
  );
}

// The phone has one button: it starts a server that is off and stops one that is on. Anything
// that is moving (or cannot be reached) shows it unavailable, saying why.
function MobileControls({
  status,
  blockedReason,
  blockedMessage,
  onStart,
  onStop,
}: Omit<PowerControlsProps, 'layout' | 'onRestart'>) {
  const reasonId = useId();
  const stopping = status === 'stopping';
  const starting = status === 'starting' || status === 'updating';
  const stops = status === 'on' || status === 'problem';
  const unavailable = blockedReason !== undefined;
  // The design names the wait in the button itself; backup and lost contact use the reason line.
  const moving = blockedReason === 'transition';

  let label = 'Ligar servidor';
  if (moving && stopping) label = 'Desligando…';
  else if (moving && starting) label = 'Ligando…';
  else if (stops) label = 'Desligar servidor';

  return (
    <>
      {unavailable && !moving && (
        <div
          id={reasonId}
          className="flex items-center justify-center gap-2 text-[13px] text-text-soft"
        >
          <WaitSpinner size={11} />
          {blockedText(blockedReason, status, blockedMessage)}
        </div>
      )}
      <button
        type="button"
        aria-disabled={unavailable || undefined}
        aria-describedby={unavailable && !moving ? reasonId : undefined}
        onClick={unavailable ? undefined : stops ? onStop : onStart}
        className={cn(
          'flex h-[52px] items-center justify-center gap-[9px] rounded-[14px] text-base font-semibold',
          unavailable && 'cursor-not-allowed border border-border bg-surface-2 text-text-subtle',
          !unavailable && 'cursor-pointer',
          !unavailable &&
            (stops
              ? 'border border-danger/30 bg-danger/14 text-state-fault-fg'
              : 'bg-state-on text-state-on-solid-fg'),
        )}
      >
        <PowerIcon size={17} strokeWidth={1.8} />
        {label}
      </button>
    </>
  );
}

// Specs, section 4. "bar" is the group of three at the top of the Painel on a computer; "mobile"
// is the single button of the phone footer.
function PowerControls({ layout, ...props }: PowerControlsProps) {
  if (layout === 'mobile') return <MobileControls {...props} />;
  return <BarControls {...props} />;
}

export { PowerControls };
export type { PowerControlsProps };
