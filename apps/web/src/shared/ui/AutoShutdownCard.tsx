import { useId, useState } from 'react';

import { formatTime } from '@/shared/utils/datetime';
import { cn } from '@/shared/utils/cn';

import { ClockIcon, ErrorMarkIcon } from './icons';
import { Switch } from './primitives/switch';

const MIN_MINUTES = 5;
const MAX_MINUTES = 240;

type AutoShutdownLayout = 'card' | 'line';

interface AutoShutdownCardProps {
  enabled: boolean;
  minutes: number;
  // Set only while the countdown runs (server on, nobody online): minutes left until it turns off.
  remainingMin?: number;
  // When the running countdown began (ISO).
  countdownStartedAt?: string;
  playersOnline: number;
  // The feature is not connected to the server yet: no times, no controls, only the notice.
  unavailable?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  // Called only with a valid value (a whole number from 5 to 240).
  onMinutesChange?: (minutes: number) => void;
  // card is the box of the computer; line is the one-line summary of the phone.
  layout?: AutoShutdownLayout;
  className?: string;
}

type Phase = 'off' | 'paused' | 'counting' | 'idle';

function phaseOf({
  enabled,
  playersOnline,
  remainingMin,
}: Pick<AutoShutdownCardProps, 'enabled' | 'playersOnline' | 'remainingMin'>): Phase {
  if (!enabled) return 'off';
  if (playersOnline > 0) return 'paused';
  return remainingMin === undefined ? 'idle' : 'counting';
}

function playersText(count: number): string {
  return `${count} ${count > 1 ? 'jogadores' : 'jogador'}`;
}

// The states of the Specs: desativado, ativo, contando, pausado.
function describe(props: AutoShutdownCardProps): { title: string; sub: string } {
  const { minutes, remainingMin, playersOnline, countdownStartedAt } = props;
  switch (phaseOf(props)) {
    case 'off':
      return { title: 'Desativado', sub: 'O servidor fica ligado até alguém desligar.' };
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
  const { minutes, remainingMin, playersOnline } = props;
  switch (phaseOf(props)) {
    case 'off':
      return 'Desligamento automático desativado';
    case 'paused':
      return `Desligamento automático pausado: ${playersText(playersOnline)} online`;
    case 'counting':
      return `Desliga em ${remainingMin} min se ninguém entrar`;
    case 'idle':
      return `Desligamento automático ativo: ${minutes} min`;
  }
}

const UNAVAILABLE_TITLE = 'Ainda não ativo';
const UNAVAILABLE_SUB =
  'O servidor não desliga sozinho por enquanto: ele só desliga quando alguém o desliga.';

function isValidMinutes(text: string): boolean {
  if (!/^\d+$/.test(text.trim())) return false;
  const value = Number(text);
  return value >= MIN_MINUTES && value <= MAX_MINUTES;
}

// `minutes` is null when there is no value to show: the field is empty, with a dash.
function MinutesField({
  minutes,
  disabled,
  onMinutesChange,
}: Pick<AutoShutdownCardProps, 'onMinutesChange'> & { minutes: number | null; disabled: boolean }) {
  const messageId = useId();
  const [text, setText] = useState(minutes === null ? '' : String(minutes));
  const [synced, setSynced] = useState<number | null>(minutes);

  // The server value changed from outside (another administrator, a scenario): show it.
  if (synced !== minutes) {
    setSynced(minutes);
    setText(minutes === null ? '' : String(minutes));
  }

  const invalid = !disabled && !isValidMinutes(text);

  return (
    <>
      <label className="mt-auto flex items-center gap-2 text-[12.5px] text-text-muted">
        Desligar após
        <span
          className={cn(
            'flex overflow-hidden rounded-sm border bg-surface-1',
            invalid ? 'border-danger' : 'border-border-strong',
          )}
        >
          <input
            type="number"
            min={MIN_MINUTES}
            max={MAX_MINUTES}
            value={text}
            placeholder="—"
            disabled={disabled}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? messageId : undefined}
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
      {invalid && (
        <span
          id={messageId}
          role="status"
          className="flex items-center gap-1.5 text-xs font-medium text-state-fault-fg"
        >
          <ErrorMarkIcon size={12} />
          Use um valor entre {MIN_MINUTES} e {MAX_MINUTES} minutos.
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
        Desligamento automático: ainda não ativo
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
          <Switch
            checked={false}
            disabled
            aria-labelledby={labelId}
            labels={{ on: 'Ativo', off: 'Inativo' }}
            className="text-xs"
          />
        </div>
        <div>
          <p className="text-sm font-semibold">{UNAVAILABLE_TITLE}</p>
          <p className="mt-0.5 text-[12.5px] leading-normal text-text-muted">{UNAVAILABLE_SUB}</p>
        </div>
        <MinutesField minutes={null} disabled />
      </section>
    );
  }

  if (layout === 'line') {
    return (
      <div
        className={cn('flex items-center gap-2 text-[13px] text-text-soft', className)}
        data-slot="auto-shutdown"
      >
        <ClockIcon />
        {linePhrase({ ...state, onEnabledChange, onMinutesChange })}
      </div>
    );
  }

  const { title, sub } = describe({ ...state, onEnabledChange, onMinutesChange });
  const counting = phaseOf(state) === 'counting';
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
        <Switch
          checked={state.enabled}
          onCheckedChange={onEnabledChange}
          aria-labelledby={labelId}
          labels={{ on: 'Ativo', off: 'Inativo' }}
          className="text-xs"
        />
      </div>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-[12.5px] leading-normal text-text-muted">{sub}</p>
      </div>
      {counting && (
        <div aria-hidden className="h-1 rounded-[2px] bg-border">
          <div className="h-full rounded-[2px] bg-text" style={{ width: `${remainingShare}%` }} />
        </div>
      )}
      <MinutesField
        minutes={state.minutes}
        disabled={!state.enabled}
        onMinutesChange={onMinutesChange}
      />
    </section>
  );
}

export { AutoShutdownCard };
export type { AutoShutdownCardProps, AutoShutdownLayout };
