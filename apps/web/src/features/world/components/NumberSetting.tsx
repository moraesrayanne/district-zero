import { useId } from 'react';

import { ErrorMarkIcon } from '@/shared/ui/icons';
import { cn } from '@/shared/utils/cn';

interface NumberSettingProps {
  name: string;
  value: string;
  unit?: string;
  // The message that blocks saving, or null while the number is valid.
  error: string | null;
  // "Entre 0 e 5.000", shown while there is no error.
  range: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

// The number field of a Mundo row (DZ Mundo): the text stays as typed, even when it is wrong, so
// the error can point at it. The shared NumberField refuses invalid text, which would hide the
// error from the review and keep "Revisar e salvar" open.
export function NumberSetting({
  name,
  value,
  unit,
  error,
  range,
  disabled = false,
  onChange,
}: NumberSettingProps) {
  const messageId = useId();
  const invalid = error !== null;

  return (
    <div>
      <div
        className={cn(
          'flex overflow-hidden rounded-[8px] border bg-surface-1',
          invalid
            ? 'border-danger'
            : 'border-border-strong focus-within:border-text focus-within:shadow-field-focus',
        )}
      >
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          aria-label={name}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={messageId}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className="min-w-0 flex-1 bg-transparent px-3 py-[9px] font-mono text-sm font-medium outline-none focus-visible:shadow-none disabled:text-text-subtle"
        />
        {unit && (
          <span className="border-l border-border-strong px-2.5 py-[9px] text-[13px] whitespace-nowrap text-text-muted">
            {unit}
          </span>
        )}
      </div>
      {error ? (
        <p
          id={messageId}
          role="alert"
          className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-state-fault-fg"
        >
          <ErrorMarkIcon size={12} />
          {error}
        </p>
      ) : (
        <p id={messageId} className="mt-[5px] text-[11.5px] text-text-muted">
          {range}
        </p>
      )}
    </div>
  );
}
