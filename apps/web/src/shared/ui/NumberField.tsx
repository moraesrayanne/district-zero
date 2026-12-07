import { CircleAlertIcon } from 'lucide-react';
import {
  useId,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';

import { cn } from '@/shared/utils/cn';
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
  className,
  disabled,
  readOnly,
  'aria-describedby': describedBy,
  ...props
}: NumberFieldProps) {
  const errorId = useId();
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

  const invalid = error !== null;
  const describedIds = [invalid ? errorId : undefined, describedBy].filter(Boolean).join(' ');

  return (
    <div className="grid w-full gap-1">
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
        className={cn(
          'h-10 w-full rounded-md border bg-surface-1 px-3 text-text-1 tabular-nums',
          'placeholder:text-text-3 disabled:cursor-not-allowed disabled:opacity-50',
          'aria-invalid:border-state-failed',
          className,
        )}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        {...props}
      />
      <p id={errorId} role="status" className="flex items-start gap-1.5 text-sm text-state-failed">
        {invalid && <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />}
        {error}
      </p>
    </div>
  );
}

export { NumberField };
export type { NumberFieldProps };
