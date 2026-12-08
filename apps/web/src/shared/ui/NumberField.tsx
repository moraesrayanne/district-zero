import {
  useId,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';

import { cn } from '@/shared/utils/cn';
import { ErrorMarkIcon } from './icons';
import {
  addExact,
  clamp,
  countDecimals,
  formatDecimalInput,
  isPendingInput,
  parseDecimalInput,
  type ParseFailure,
} from '@/shared/utils/number-input';

const PAGE_STEPS = 10;

type NumberFieldProps = Omit<
  ComponentProps<'input'>,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode' | 'role' | 'min' | 'max' | 'step'
> & {
  value: number | null | undefined;
  // Never called with a number the person did not mean: invalid text keeps the old value.
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  grouping?: boolean;
  // The unit sits inside the field, after the number ("zumbis", "min", "×").
  unit?: string;
  // An error the form found (the server refused the value, say), shown in place of the field's own.
  error?: string;
  // The ▲▼ buttons for the mouse. They default to on for whole numbers and off for decimals.
  stepper?: boolean;
};

interface Evaluation {
  error: string | null;
  emit: boolean;
  value: number | null;
}

function failureMessage(reason: ParseFailure, decimals: number): string {
  if (reason === 'too-large') return 'Esse número é grande demais.';
  if (reason === 'decimals') {
    if (decimals === 0) return 'Use um número inteiro, sem casas decimais.';
    return `Use no máximo ${decimals} ${decimals === 1 ? 'casa decimal' : 'casas decimais'}.`;
  }
  return decimals === 0 ? 'Digite um número inteiro.' : 'Digite um número, por exemplo 1,5.';
}

function NumberField({
  value,
  onChange,
  onBlur,
  onKeyDown,
  min,
  max,
  step = 1,
  decimals = 0,
  grouping = false,
  unit,
  error: externalError,
  stepper = decimals === 0,
  className,
  disabled,
  readOnly,
  'aria-describedby': describedBy,
  ...props
}: NumberFieldProps) {
  const errorId = useId();
  const unitId = useId();
  const current = value ?? null;
  const format = (number: number | null) => formatDecimalInput(number, decimals, grouping);
  const formatBound = (bound: number) => formatDecimalInput(bound, countDecimals(bound), grouping);

  const [text, setText] = useState(() => format(current));
  const [error, setError] = useState<string | null>(null);
  const [synced, setSynced] = useState(current);

  // The parent changed the value (a form reset, for instance): show it, dropping what was typed.
  if (current !== synced) {
    setSynced(current);
    setText(format(current));
    setError(null);
  }

  function rangeMessage(): string {
    if (min !== undefined && max !== undefined) {
      return `Use um valor entre ${formatBound(min)} e ${formatBound(max)}.`;
    }
    if (min !== undefined) return `O valor mínimo é ${formatBound(min)}.`;
    return `O valor máximo é ${formatBound(max ?? 0)}.`;
  }

  function evaluate(raw: string): Evaluation {
    if (isPendingInput(raw)) return { error: null, emit: false, value: null };

    const parsed = parseDecimalInput(raw, decimals);
    if (!parsed.ok) {
      return { error: failureMessage(parsed.reason, decimals), emit: false, value: null };
    }

    const number = parsed.value;
    const outOfRange =
      number !== null &&
      ((min !== undefined && number < min) || (max !== undefined && number > max));
    if (outOfRange) return { error: rangeMessage(), emit: false, value: null };
    return { error: null, emit: true, value: number };
  }

  function emit(next: number | null) {
    setSynced(next);
    onChange(next);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const raw = event.target.value;
    setText(raw);
    const result = evaluate(raw);
    setError(result.error);
    if (result.emit) emit(result.value);
  }

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    if (isPendingInput(text)) setError(failureMessage('format', decimals));
    else if (!error) setText(format(current));
    onBlur?.(event);
  }

  function commit(next: number) {
    setText(format(next));
    setError(null);
    emit(next);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (disabled || readOnly || event.altKey || event.ctrlKey || event.metaKey) return;

    const base = current ?? 0;
    const pageStep = Number((step * PAGE_STEPS).toFixed(countDecimals(step)));
    const keys: Record<string, number | undefined> = {
      ArrowUp: addExact(base, step),
      ArrowDown: addExact(base, -step),
      PageUp: addExact(base, pageStep),
      PageDown: addExact(base, -pageStep),
      Home: min,
      End: max,
    };
    const next = keys[event.key];
    if (next === undefined) return;

    event.preventDefault();
    commit(clamp(next, min, max));
  }

  const shownError = externalError ?? error;
  const invalid = shownError !== null;
  const describedIds = [invalid ? errorId : undefined, unit ? unitId : undefined, describedBy]
    .filter(Boolean)
    .join(' ');
  const cannotEdit = disabled || readOnly;

  return (
    <div className="w-full">
      <div
        aria-invalid={invalid || undefined}
        className={cn(
          'flex overflow-hidden rounded-[8px] border border-border-strong bg-surface-1 transition-colors',
          'focus-within:border-text focus-within:shadow-field-focus',
          'aria-invalid:border-danger',
          cannotEdit && 'text-text-subtle',
          className,
        )}
      >
        <input
          data-slot="number-field"
          type="text"
          inputMode="decimal"
          role="spinbutton"
          autoComplete="off"
          spellCheck={false}
          value={text}
          disabled={disabled}
          readOnly={readOnly}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={invalid ? undefined : (current ?? undefined)}
          aria-valuetext={invalid || current === null ? undefined : format(current)}
          aria-invalid={invalid || undefined}
          aria-describedby={describedIds || undefined}
          className="min-w-0 flex-1 bg-transparent px-3 py-[9px] font-mono text-sm font-medium tabular-nums outline-none placeholder:text-text-subtle focus-visible:shadow-none disabled:cursor-not-allowed"
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          {...props}
        />
        {unit && (
          <span
            id={unitId}
            className="border-l border-border-strong px-2.5 py-[9px] text-[13px] text-text-muted"
          >
            {unit}
          </span>
        )}
        {stepper && !cannotEdit && (
          <span
            aria-hidden
            className="flex flex-col border-l border-border-strong text-[9px] text-text-muted"
          >
            <button
              type="button"
              tabIndex={-1}
              className="grid flex-1 place-items-center px-2 hover:bg-surface-3"
              onClick={() => {
                commit(clamp(addExact(current ?? 0, step), min, max));
              }}
            >
              ▲
            </button>
            <button
              type="button"
              tabIndex={-1}
              className="grid flex-1 place-items-center border-t border-border-strong px-2 hover:bg-surface-3"
              onClick={() => {
                commit(clamp(addExact(current ?? 0, -step), min, max));
              }}
            >
              ▼
            </button>
          </span>
        )}
      </div>
      <p
        id={errorId}
        role="status"
        className={cn(
          'flex items-center gap-1.5 text-[12.5px] font-medium text-state-fault-fg',
          invalid && 'mt-1.5',
        )}
      >
        {invalid && <ErrorMarkIcon size={13} />}
        {shownError}
      </p>
    </div>
  );
}

export { NumberField };
export type { NumberFieldProps };
