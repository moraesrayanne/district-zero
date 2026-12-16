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

interface MobileButtonProps extends Omit<ComponentProps<'button'>, 'type'> {
  tone: 'start' | 'stop' | 'restart';
  available: boolean;
}

function MobileButton({
  tone,
  available,
  onClick,
  className,
  children,
  ...props
}: MobileButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={!available || undefined}
      onClick={available ? onClick : undefined}
      className={cn(
        'flex h-[52px] items-center justify-center gap-[9px] rounded-[14px] text-base font-semibold',
        !available && 'cursor-not-allowed border border-border bg-surface-2 text-text-subtle',
        available && 'cursor-pointer',
        available && tone === 'start' && 'bg-state-on text-state-on-solid-fg',
        available && tone === 'stop' && 'border border-danger/30 bg-danger/14 text-state-fault-fg',
        available && tone === 'restart' && 'border border-border bg-surface-2 text-text',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

// The phone footer has one button while the server is off or moving: it starts a server that is
// off. A server that is on shows Reiniciar beside Desligar (the design left Reiniciar out; it was
// added at the maintainer's request). Anything that is moving (or cannot be reached) shows it
// unavailable, saying why.
function MobileControls({
  status,
  blockedReason,
  blockedMessage,
  onStart,
  onRestart,
  onStop,
}: Omit<PowerControlsProps, 'layout'>) {
  const reasonId = useId();
  const stopping = status === 'stopping';
  const starting = status === 'starting' || status === 'updating';
  const stops = status === 'on' || status === 'problem';
  const unavailable = blockedReason !== undefined;
  // The design names the wait in the button itself; backup and lost contact use the reason line.
  const moving = blockedReason === 'transition';
  const describedBy = unavailable && !moving ? reasonId : undefined;

  let label = 'Ligar servidor';
  if (moving && stopping) label = 'Desligando…';
  else if (moving && starting) label = 'Ligando…';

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
      {stops ? (
        // Wraps onto two rows when the width (a narrow phone, a zoomed page) cannot hold both.
        <div className="flex flex-wrap gap-2">
          <MobileButton
            tone="restart"
            available={!unavailable}
            onClick={onRestart}
            aria-describedby={describedBy}
            className="flex-[1_1_120px]"
          >
            <RestartIcon size={17} />
            Reiniciar
          </MobileButton>
          <MobileButton
            tone="stop"
            available={!unavailable}
            onClick={onStop}
            aria-describedby={describedBy}
            className="flex-[2_1_190px]"
          >
            <PowerIcon size={17} strokeWidth={1.8} />
            Desligar servidor
          </MobileButton>
        </div>
      ) : (
        <MobileButton
          tone="start"
          available={!unavailable}
          onClick={onStart}
          aria-describedby={describedBy}
        >
          <PowerIcon size={17} strokeWidth={1.8} />
          {label}
        </MobileButton>
      )}
    </>
  );
}

// Specs, section 4. "bar" is the group of three at the top of the Painel on a computer; "mobile"
// is the footer of the phone.
function PowerControls({ layout, ...props }: PowerControlsProps) {
  if (layout === 'mobile') return <MobileControls {...props} />;
  return <BarControls {...props} />;
}

export { PowerControls };
export type { PowerControlsProps };
