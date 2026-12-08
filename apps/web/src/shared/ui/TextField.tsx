import { useId, type ComponentProps, type ReactNode } from 'react';

import { cn } from '@/shared/utils/cn';

import { ErrorMarkIcon } from './icons';

type TextFieldProps = Omit<ComponentProps<'input'>, 'size'> & {
  label: ReactNode;
  // The text of the problem: it sits under the field with an icon, and the border turns red.
  error?: string;
  // "md" is the field of the Design System (14 px); "lg" is the one of the login screens (15 px).
  size?: 'md' | 'lg';
};

// The label is always visible above the field. Ref goes to the input, so a form library can
// focus the first field with a problem.
function TextField({
  label,
  error,
  size = 'md',
  id,
  className,
  'aria-describedby': describedBy,
  'aria-invalid': ariaInvalid,
  ref,
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const invalid = error !== undefined;
  const describedIds = [invalid ? errorId : undefined, describedBy].filter(Boolean).join(' ');

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[13px] font-medium">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        data-slot="text-field"
        aria-invalid={invalid || ariaInvalid || undefined}
        aria-describedby={describedIds || undefined}
        className={cn(
          'rounded-[8px] border border-border-strong bg-surface-1 px-3 text-text outline-none transition-colors',
          'focus:border-text focus:shadow-field-focus aria-invalid:border-danger',
          'disabled:cursor-not-allowed disabled:text-text-subtle',
          size === 'lg' ? 'py-[11px] text-[15px]' : 'py-[9px] text-sm',
          className,
        )}
        {...props}
      />
      {invalid && (
        <p
          id={errorId}
          className="flex items-center gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
        >
          <ErrorMarkIcon size={13} />
          {error}
        </p>
      )}
    </div>
  );
}

export { TextField };
export type { TextFieldProps };
