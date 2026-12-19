import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import { ApiError } from '@/shared/api/errors';
import { Button } from '@/shared/ui/primitives/button';
import { OtpInput } from '@/shared/ui/primitives/input-otp';

import { usePending } from '../hooks/usePending';
import { totpErrorMessage } from '../messages';
import { FormAlert } from './FormAlert';

const CODE_LENGTH = 6;

interface ConfirmCodeFormProps {
  // Resolves when the code was right; rejects with the ApiError otherwise.
  onSubmit: (code: string) => Promise<void>;
  // Offered every error but a wrong code. True when the parent dealt with it (the QR code
  // expired, the account is locked); false leaves the message to this form.
  onFailure: (error: unknown) => boolean;
}

// The code the app shows right now, to be sure the key was added. Same boxes as the login.
export function ConfirmCodeForm({ onSubmit, onFailure }: ConfirmCodeFormProps) {
  const inputId = useId();
  const alertId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // A refused code stays in the boxes; sending it again would only use up an attempt.
  const [refused, setRefused] = useState<string | null>(null);
  const { isPending, run } = usePending();
  const complete = code.length === CODE_LENGTH;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!complete || isPending) return;
    if (code === refused) {
      inputRef.current?.focus();
      return;
    }
    setProblem(null);

    try {
      await run(() => onSubmit(code));
    } catch (error) {
      const wrongCode = error instanceof ApiError && error.code === 'INVALID_CODE';
      if (!wrongCode && onFailure(error)) return;
      setProblem(totpErrorMessage(error));
      if (wrongCode) setRefused(code);
      inputRef.current?.focus();
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-2.5">
      <label htmlFor={inputId} className="text-[13px] font-medium">
        Código de 6 dígitos
      </label>
      <OtpInput
        ref={inputRef}
        id={inputId}
        value={code}
        onChange={(next) => {
          setCode(next);
          setProblem(null);
        }}
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem ? alertId : undefined}
      />
      {problem && <FormAlert id={alertId}>{problem}</FormAlert>}
      <Button
        type="submit"
        loading={isPending}
        aria-disabled={!complete || undefined}
        className="mt-1.5 h-11 w-full rounded-[9px] text-[14.5px] unavailable:cursor-pointer unavailable:text-text-muted"
      >
        Confirmar
      </Button>
    </form>
  );
}
