import { AccountLockedDetails } from '@dz/shared';
import { Link } from '@tanstack/react-router';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

import { ApiError } from '@/shared/api/errors';
import { Button } from '@/shared/ui/primitives/button';
import { OtpInput } from '@/shared/ui/primitives/input-otp';

import { useTotp } from '../hooks/useTotp';
import { totpErrorMessage } from '../messages';
import { FormAlert } from './FormAlert';

const CODE_LENGTH = 6;

interface TotpFormProps {
  redirect: string | undefined;
  onLocked: (lockedUntil: string) => void;
  // The 10 minutes to type the code ran out: the person starts again from the password.
  onExpired: () => void;
}

export function TotpForm({ redirect, onLocked, onExpired }: TotpFormProps) {
  const inputId = useId();
  const alertId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // The code the API refused. It stays in the boxes (as in the design), and sending it again
  // would only burn one of the attempts before the lock.
  const [refused, setRefused] = useState<string | null>(null);
  const { submit: sendCode, isPending } = useTotp(redirect);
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
      await sendCode({ code });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ACCOUNT_LOCKED') {
        const details = AccountLockedDetails.safeParse(error.details);
        if (details.success) return onLocked(details.data.lockedUntil);
      }
      if (error instanceof ApiError && error.code === 'UNAUTHORIZED') return onExpired();
      setProblem(totpErrorMessage(error));
      if (error instanceof ApiError && error.code === 'INVALID_CODE') setRefused(code);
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
        Verificar
      </Button>
      <div className="flex justify-between text-[13px] font-medium">
        <p className="max-w-[270px] py-1 text-[12.5px] leading-normal font-normal text-text-muted">
          Perdeu o celular? Peça a outro administrador para redefinir o seu 2FA pelo servidor.
        </p>
        <Link to="/login" className="py-1 text-text-muted hover:text-text">
          Voltar
        </Link>
      </div>
    </form>
  );
}
