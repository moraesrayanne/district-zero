import {
  AUTO_SHUTDOWN_MAX_MINUTES as MAX_MINUTES,
  AUTO_SHUTDOWN_MIN_MINUTES as MIN_MINUTES,
  AUTO_SHUTDOWN_STEP_MINUTES as STEP_MINUTES,
  type AutoShutdownSuspendReason,
} from '@dz/shared';
import { useId, useState } from 'react';

import { ERROR_MESSAGES } from '@/shared/api/errors';
import { formatTime } from '@/shared/utils/datetime';
import { cn } from '@/shared/utils/cn';

import { AUTO_SHUTDOWN_REASON_TEXT } from './auto-shutdown-reasons';
import { ClockIcon, ErrorMarkIcon } from './icons';
import { Switch } from './primitives/switch';

type AutoShutdownLayout = 'card' | 'line';

interface AutoShutdownCardProps {
  enabled: boolean;
  minutes: number;
  // Set only while the countdown runs (server on, nobody online): minutes left until it turns off.
  remainingMin?: number;
  // When the running countdown began (ISO).
  countdownStartedAt?: string;
  playersOnline: number;
  // Set while the function is on but doubts stop the countdown ("Em espera"): the reason is the
  // text of the card. It wins over the countdown and over the players.
  suspendedReason?: AutoShutdownSuspendReason;
  // The situation could not be read: no times, no controls, only the notice.
  unavailable?: boolean;
  // Only the state and the countdown: no switch and no field. For who may not change it.
  readOnly?: boolean;
  // The server refused the last value typed: the message shows in the field until the next change.
  minutesError?: string;
  onEnabledChange?: (enabled: boolean) => void;
  // Called only with a valid value (a multiple of 5 from 10 to 240).
  onMinutesChange?: (minutes: number) => void;
  // card is the box of the computer; line is the one-line summary of the phone.
  layout?: AutoShutdownLayout;
  className?: string;
}

type Phase = 'off' | 'suspended' | 'paused' | 'counting' | 'idle';

function phaseOf({
  enabled,
  playersOnline,
  remainingMin,
  suspendedReason,
}: Pick<
  AutoShutdownCardProps,
  'enabled' | 'playersOnline' | 'remainingMin' | 'suspendedReason'
>): Phase {
  if (!enabled) return 'off';
  if (suspendedReason !== undefined) return 'suspended';
  if (playersOnline > 0) return 'paused';
  return remainingMin === undefined ? 'idle' : 'counting';
}

function playersText(count: number): string {
  return `${count} ${count > 1 ? 'jogadores' : 'jogador'}`;
}

// The states of the Specs: desativado, ativo, contando, pausado, em espera.
function describe(props: AutoShutdownCardProps): { title: string; sub: string } {
  const { minutes, remainingMin, playersOnline, countdownStartedAt, suspendedReason } = props;
  switch (phaseOf(props)) {
    case 'off':
      return { title: 'Desativado', sub: 'O servidor fica ligado até alguém desligar.' };
    case 'suspended':
      return {
        title: 'Em espera',
        sub: AUTO_SHUTDOWN_REASON_TEXT[suspendedReason ?? 'players_unknown'].sub,
      };
    case 'paused':
      return {
        title: `Pausado: ${playersText(playersOnline)} online`,
        sub: `Volta a contar quando todos saírem. Desliga após ${minutes} min vazio.`,
      };
    case 'counting':
      return {
        title: `Desliga em ${remainingMin} min se ninguém entrar`,
        sub: `Contagem de ${minutes} min começou às ${formatTime(countdownStartedAt)}.`,
      };
    case 'idle':
      return { title: 'Ativo', sub: `Quando ligar, desliga após ${minutes} min sem jogadores.` };
  }
}

function linePhrase(props: AutoShutdownCardProps): string {
  const { minutes, remainingMin, playersOnline, suspendedReason } = props;
  switch (phaseOf(props)) {
    case 'off':
      return 'Desligamento automático desativado';
    case 'suspended':
      return `Desligamento automático em espera: ${AUTO_SHUTDOWN_REASON_TEXT[suspendedReason ?? 'players_unknown'].line}`;
    case 'paused':
      return `Desligamento automático pausado: ${playersText(playersOnline)} online`;
    case 'counting':
      return `Desliga em ${remainingMin} min se ninguém entrar`;
    case 'idle':
      return `Desligamento automático ativo: ${minutes} min`;
  }
}

const UNAVAILABLE_TITLE = 'Sem informação';
const UNAVAILABLE_SUB =
  'Não foi possível ler a situação do desligamento automático. Recarregue a página em instantes.';

function isValidMinutes(text: string): boolean {
  if (!/^\d+$/.test(text.trim())) return false;
  const value = Number(text);
  return value >= MIN_MINUTES && value <= MAX_MINUTES && value % STEP_MINUTES === 0;
}

// `minutes` is null when there is no value to show: the field is empty, with a dash.
function MinutesField({
  minutes,
  disabled,
  error,
  onMinutesChange,
}: Pick<AutoShutdownCardProps, 'onMinutesChange'> & {
  minutes: number | null;
  disabled: boolean;
  error?: string;
}) {
  const messageId = useId();
  const [text, setText] = useState(minutes === null ? '' : String(minutes));
  const [synced, setSynced] = useState<number | null>(minutes);

  // The server value changed from outside (another administrator, a scenario): show it.
  if (synced !== minutes) {
    setSynced(minutes);
    setText(minutes === null ? '' : String(minutes));
  }

  const invalid = !disabled && !isValidMinutes(text);
  // The message of the contract, the same for a value refused here and one refused by the server.
  const message = invalid ? ERROR_MESSAGES.AUTO_SHUTDOWN_INVALID : disabled ? undefined : error;

  return (
    <>
      <label className="mt-auto flex items-center gap-2 text-[12.5px] text-text-muted">
        Desligar após
        <span
          className={cn(
            'flex overflow-hidden rounded-sm border bg-surface-1',
            message ? 'border-danger' : 'border-border-strong',
          )}
        >
          <input
            type="number"
            min={MIN_MINUTES}
            max={MAX_MINUTES}
            step={STEP_MINUTES}
            value={text}
            placeholder="—"
            disabled={disabled}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? messageId : undefined}
            onChange={(event) => {
              setText(event.target.value);
              if (!isValidMinutes(event.target.value)) return;
              const next = Number(event.target.value);
              setSynced(next);
              onMinutesChange?.(next);
            }}
            className="w-[68px] bg-transparent px-2 py-1.5 font-mono text-[13px] font-medium text-text outline-none focus-visible:shadow-none disabled:text-text-subtle"
          />
          <span className="border-l border-border-strong px-2 py-1.5 text-[12.5px] text-text-muted">
            min
          </span>
        </span>
        sem jogadores
      </label>
      {message && (
        <span
          id={messageId}
          role="status"
          className="flex items-center gap-1.5 text-xs font-medium text-state-fault-fg"
        >
          <ErrorMarkIcon size={12} />
          {message}
        </span>
      )}
    </>
  );
}

// Specs, section 4. On a phone only the one-line summary shows: the settings are changed on a
// computer.
function AutoShutdownCard({
  layout = 'card',
  className,
  unavailable = false,
  readOnly = false,
  minutesError,
  onEnabledChange,
  onMinutesChange,
  ...state
}: AutoShutdownCardProps) {
  const labelId = useId();

  if (unavailable) {
    return layout === 'line' ? (
      <div
        className={cn('flex items-center gap-2 text-[13px] text-text-soft', className)}
        data-slot="auto-shutdown"
      >
        <ClockIcon />
        Desligamento automático: sem informação
      </div>
    ) : (
      <section
        aria-labelledby={labelId}
        data-slot="auto-shutdown"
        className={cn(
          'flex flex-col gap-2.5 rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)',
          className,
        )}
      >
        <div className="flex items-center justify-between text-[12.5px] font-medium text-text-muted">
          <h2 id={labelId} className="font-medium">
            Desligamento automático
          </h2>
          {!readOnly && (
            <Switch
              checked={false}
              disabled
              aria-labelledby={labelId}
              labels={{ on: 'Ativo', off: 'Inativo' }}
              className="text-xs"
            />
          )}
        </div>
        <div>
          <p className="text-sm font-semibold">{UNAVAILABLE_TITLE}</p>
          <p className="mt-0.5 text-[12.5px] leading-normal text-text-muted">{UNAVAILABLE_SUB}</p>
        </div>
        {!readOnly && <MinutesField minutes={null} disabled />}
      </section>
    );
  }

  if (layout === 'line') {
    return (
      <div
        className={cn('flex items-center gap-2 text-[13px] text-text-soft', className)}
        data-slot="auto-shutdown"
      >
        {state.enabled && state.suspendedReason !== undefined ? (
          <ErrorMarkIcon size={14} />
        ) : (
          <ClockIcon />
        )}
        {linePhrase({ ...state, onEnabledChange, onMinutesChange })}
      </div>
    );
  }

  const { title, sub } = describe({ ...state, onEnabledChange, onMinutesChange });
  const phase = phaseOf(state);
  const counting = phase === 'counting';
  const remainingShare = counting
    ? Math.min(100, Math.max(0, ((state.remainingMin ?? 0) / state.minutes) * 100))
    : 0;

  return (
    <section
      aria-labelledby={labelId}
      data-slot="auto-shutdown"
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)',
        className,
      )}
    >
      <div className="flex items-center justify-between text-[12.5px] font-medium text-text-muted">
        <h2 id={labelId} className="font-medium">
          Desligamento automático
        </h2>
        {!readOnly && (
          <Switch
            checked={state.enabled}
            onCheckedChange={onEnabledChange}
            aria-labelledby={labelId}
            labels={{ on: 'Ativo', off: 'Inativo' }}
            className="text-xs"
          />
        )}
      </div>
      <div>
        {/* Read when the text changes: the countdown is renewed only when the minute changes. */}
        <p role="status" className="flex items-center gap-1.5 text-sm font-semibold">
          {phase === 'suspended' && <ErrorMarkIcon size={14} />}
          {title}
        </p>
        <p className="mt-0.5 text-[12.5px] leading-normal text-text-muted">{sub}</p>
      </div>
      {counting && (
        <div aria-hidden className="h-1 rounded-[2px] bg-border">
          <div className="h-full rounded-[2px] bg-text" style={{ width: `${remainingShare}%` }} />
        </div>
      )}
      {!readOnly && (
        <MinutesField
          minutes={state.minutes}
          disabled={!state.enabled}
          error={minutesError}
          onMinutesChange={onMinutesChange}
        />
      )}
    </section>
  );
}

export { AutoShutdownCard };
export type { AutoShutdownCardProps, AutoShutdownLayout };
