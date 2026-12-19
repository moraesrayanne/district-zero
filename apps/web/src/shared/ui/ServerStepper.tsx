import { START_STEPS, type StartStep } from '@dz/shared';
import type { CSSProperties } from 'react';

import { cn } from '@/shared/utils/cn';

import { StepDoneIcon, StepTodoIcon } from './icons';
import { formatStepDuration, STEP_LABELS } from './stepper';

type StepperTone = 'updating' | 'transition';
type StepperOrientation = 'horizontal' | 'vertical';

type StepState = 'done' | 'current' | 'todo';

const STATE_TEXT: Record<StepState, string> = {
  done: 'concluída',
  current: 'em andamento',
  todo: 'pendente',
};

interface ServerStepperProps {
  current: StartStep;
  tone: StepperTone;
  orientation?: StepperOrientation;
  // How long each finished step took, in milliseconds. The progress is by steps, never a percent.
  durations?: Partial<Record<StartStep, number>>;
  className?: string;
}

const ACCENT: Record<StepperTone, string> = {
  updating: 'var(--dz-state-updating)',
  transition: 'var(--dz-state-transition)',
};

function Spinner({ size, accent }: { size: number; accent: string }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, borderColor: accent, borderRightColor: 'transparent' }}
      className="box-border animate-dz-spin rounded-full border-2 motion-reduce:animate-none"
    />
  );
}

function StepIcon({ state, size, accent }: { state: StepState; size: number; accent: string }) {
  if (state === 'done') return <StepDoneIcon size={size} color={accent} />;
  if (state === 'current') return <Spinner size={size} accent={accent} />;
  return <StepTodoIcon size={size} />;
}

function stateOf(index: number, currentIndex: number): StepState {
  if (index < currentIndex) return 'done';
  return index === currentIndex ? 'current' : 'todo';
}

// Specs, section 4. The state is also written for screen readers: the icon is only a shape.
function ServerStepper({
  current,
  tone,
  orientation = 'horizontal',
  durations,
  className,
}: ServerStepperProps) {
  const currentIndex = START_STEPS.indexOf(current);
  const accent = ACCENT[tone];
  const vertical = orientation === 'vertical';
  const currentColor = tone === 'updating' ? 'text-state-updating-fg' : 'text-state-transition-fg';

  return (
    <ol
      aria-label="Progresso por etapas"
      className={cn(
        'm-0 list-none p-0',
        vertical ? 'flex flex-col' : 'grid grid-cols-4 gap-2',
        className,
      )}
      style={{ '--stepper-accent': accent } as CSSProperties}
    >
      {START_STEPS.map((step, index) => {
        const state = stateOf(index, currentIndex);
        const label = STEP_LABELS[step];
        const duration = durations?.[step];

        if (vertical) {
          // The phone says "ok" for a finished step (DZ Painel Mobile); the computer, how long it took.
          const note = state === 'done' ? 'ok' : state === 'current' ? 'agora' : '';
          const last = index === START_STEPS.length - 1;
          return (
            <li
              key={step}
              aria-current={state === 'current' ? 'step' : undefined}
              className="flex min-h-[34px] gap-3"
            >
              <div className="flex w-4 flex-col items-center">
                <StepIcon state={state} size={16} accent={accent} />
                <span
                  aria-hidden
                  className={cn(
                    'my-[3px] w-0.5 flex-1',
                    last && 'bg-transparent',
                    !last && (state === 'done' ? 'bg-(--stepper-accent)' : 'bg-border'),
                  )}
                />
              </div>
              <div
                className={cn(
                  'pb-3 text-[15px]',
                  state === 'current' ? 'font-semibold' : 'font-medium',
                  state === 'todo' ? 'text-text-muted' : 'text-text',
                )}
              >
                <span className="sr-only">Etapa {STATE_TEXT[state]}: </span>
                {label}
                <span className="ml-2 font-mono text-xs font-normal text-text-muted">{note}</span>
              </div>
            </li>
          );
        }

        const note = state === 'done' && duration !== undefined ? formatStepDuration(duration) : '';
        return (
          <li key={step} aria-current={state === 'current' ? 'step' : undefined}>
            <div
              aria-hidden
              className={cn(
                'h-1 rounded-[2px]',
                state === 'done' && 'bg-(--stepper-accent)',
                state === 'todo' && 'bg-border',
              )}
              style={
                state === 'current'
                  ? {
                      background:
                        'linear-gradient(90deg, var(--stepper-accent) 45%, var(--dz-avatar) 45%)',
                    }
                  : undefined
              }
            />
            <div
              className={cn(
                'mt-[9px] flex items-center gap-[7px] text-[13px]',
                state === 'current' ? 'font-semibold' : 'font-medium',
                state === 'todo' && 'text-text-muted',
                state === 'current' && currentColor,
              )}
            >
              <StepIcon state={state} size={14} accent={accent} />
              <span className="sr-only">Etapa {STATE_TEXT[state]}: </span>
              {label}
            </div>
            <div className="mt-0.5 pl-[21px] font-mono text-[11.5px] text-text-muted">{note}</div>
          </li>
        );
      })}
    </ol>
  );
}

export { ServerStepper };
export type { ServerStepperProps, StepperOrientation, StepperTone };
