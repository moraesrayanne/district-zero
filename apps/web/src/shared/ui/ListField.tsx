import { useId, useState, type KeyboardEvent } from 'react';

import { cn } from '@/shared/utils/cn';

interface ListFieldProps {
  label: string;
  values: readonly string[];
  onChange: (values: string[]) => void;
  // Shown while the field has no text typed and no value.
  placeholder?: string;
  // What ends a value besides Enter; a pasted text is split by it too.
  separator?: string;
  className?: string;
}

// A field of many short values (the Mod IDs of a mod): each one is a chip with its own remove
// button. Enter or the separator ends the value being typed; Backspace on an empty box removes
// the last one.
function ListField({
  label,
  values,
  onChange,
  placeholder = 'Adicionar',
  separator = ',',
  className,
}: ListFieldProps) {
  const inputId = useId();
  const [text, setText] = useState('');

  function add(raw: string) {
    const incoming = raw
      .split(separator)
      .map((value) => value.trim())
      .filter((value) => value && !values.includes(value));
    setText('');
    if (incoming.length > 0) onChange([...values, ...new Set(incoming)]);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === separator) {
      event.preventDefault();
      add(text);
      return;
    }
    if (event.key === 'Backspace' && text === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  }

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-[13px] font-medium">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-[8px] border border-border-strong bg-surface-1 px-2 py-[7px] font-mono text-[13px] focus-within:border-text focus-within:shadow-field-focus">
        {values.map((value) => (
          <span
            key={value}
            data-slot="list-chip"
            className="flex items-center gap-1.5 rounded-[5px] bg-border px-2 py-[3px]"
          >
            {value}
            <button
              type="button"
              aria-label={`Remover ${value}`}
              onClick={() => {
                onChange(values.filter((candidate) => candidate !== value));
              }}
              className="cursor-pointer rounded-xs text-text-muted hover:text-text"
            >
              <span aria-hidden>×</span>
            </button>
          </span>
        ))}
        <input
          id={inputId}
          value={text}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            add(text);
          }}
          className="min-w-[80px] flex-1 bg-transparent font-sans text-[13px] text-text outline-none placeholder:text-text-subtle focus-visible:shadow-none"
        />
      </div>
    </div>
  );
}

export { ListField };
export type { ListFieldProps };
