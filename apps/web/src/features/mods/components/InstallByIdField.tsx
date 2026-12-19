import { useState, type FormEvent, type Ref } from 'react';

import { Button } from '@/shared/ui/primitives/button';
import { TextField } from '@/shared/ui/TextField';

import { parseWorkshopIdInput } from '../utils/workshop-id';

const INVALID = 'Digite só o número do item ou cole o endereço da página dele na Workshop.';

interface InstallByIdFieldProps {
  onInstall: (workshopId: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}

// "Instalar pelo Workshop ID": the number, or the address of the item on the Steam. What is not
// one of them is refused here, without asking the API.
export function InstallByIdField({ onInstall, inputRef }: InstallByIdFieldProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const workshopId = parseWorkshopIdInput(text);
    if (workshopId === null) {
      setError(INVALID);
      return;
    }
    setError(undefined);
    setText('');
    onInstall(workshopId);
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex items-start gap-2">
      <TextField
        ref={inputRef}
        label="Instalar pelo Workshop ID"
        placeholder="Número ou endereço da página"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        value={text}
        error={error}
        onChange={(event) => {
          setText(event.target.value);
          setError(undefined);
        }}
        className="w-[280px] font-mono text-[13px]"
      />
      <Button type="submit" variant="secondary" className="mt-[25px] px-3 py-[8px]">
        Instalar
      </Button>
    </form>
  );
}
