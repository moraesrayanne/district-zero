import { zodResolver } from '@hookform/resolvers/zod';
import { AccountLockedDetails, Password } from '@dz/shared';
import { useState, type ReactNode } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { ApiError, ERROR_MESSAGES } from '@/shared/api/errors';
import { ErrorMarkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { TextField } from '@/shared/ui/TextField';
import { cn } from '@/shared/utils/cn';

import { changePassword } from '../api';
import { useRefreshSessions } from '../hooks/useSessions';

import { AccountCard } from './AccountCard';

const TEXT = {
  currentRequired: 'Digite a senha atual.',
  length: 'A senha precisa ter de 12 a 128 caracteres.',
  mismatch: 'As senhas não são iguais.',
  wrongCurrent: 'Senha atual incorreta.',
  rateLimited: 'Muitas tentativas deste endereço. Espere um minuto.',
  success: 'Senha alterada. As outras sessões foram encerradas.',
} as const;

const FormValues = z
  .object({ password: z.string(), newPassword: z.string(), confirmation: z.string() })
  .superRefine((values, context) => {
    if (values.password === '') {
      context.addIssue({ code: 'custom', path: ['password'], message: TEXT.currentRequired });
    }
    if (!Password.safeParse(values.newPassword).success) {
      context.addIssue({ code: 'custom', path: ['newPassword'], message: TEXT.length });
      return;
    }
    if (values.confirmation !== values.newPassword) {
      context.addIssue({ code: 'custom', path: ['confirmation'], message: TEXT.mismatch });
    }
  });
type FormValues = z.infer<typeof FormValues>;

const EMPTY: FormValues = { password: '', newPassword: '', confirmation: '' };

type RuleState = 'pending' | 'met' | 'refused';

const RULE_LABEL: Record<RuleState, string> = {
  pending: ': falta cumprir',
  met: ': cumprido',
  refused: ': recusada',
};

function Rule({ state, children }: { state: RuleState; children: ReactNode }) {
  return (
    <li
      className={cn(
        'flex items-center gap-2 text-[12.5px]',
        state === 'met' && 'text-text',
        state === 'pending' && 'text-text-muted',
        state === 'refused' && 'text-state-fault-fg',
      )}
    >
      {state === 'refused' ? (
        <ErrorMarkIcon size={13} />
      ) : (
        <svg aria-hidden width="13" height="13" viewBox="0 0 14 14" className="flex-none">
          <circle
            cx="7"
            cy="7"
            r="6"
            fill={state === 'met' ? 'var(--dz-state-on)' : 'none'}
            stroke={state === 'met' ? 'var(--dz-state-on)' : 'var(--dz-text-subtle)'}
            strokeWidth="1.2"
          />
          {state === 'met' && (
            <path
              d="M4.3 7.2l1.8 1.8 3.6-3.8"
              fill="none"
              stroke="var(--dz-bg)"
              strokeWidth="1.6"
            />
          )}
        </svg>
      )}
      {children}
      <span className="sr-only">{RULE_LABEL[state]}</span>
    </li>
  );
}

interface PasswordCardProps {
  // The account got locked by wrong passwords (ISO time it ends).
  onLocked: (lockedUntil: string) => void;
}

// Password change (DZ Conta): the current password (which is also the confirmation AUT-07 asks
// for), the new one twice, and the rules the new one must meet, answering while the person types.
// The passwords live only in the form: no mutation, so none reaches the query cache.
export function PasswordCard({ onLocked }: PasswordCardProps) {
  const refreshSessions = useRefreshSessions();
  const [problem, setProblem] = useState<string | null>(null);
  const [reused, setReused] = useState(false);
  const [pending, setPending] = useState(false);
  const {
    register,
    handleSubmit,
    control,
    reset,
    resetField,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(FormValues), defaultValues: EMPTY });
  const [current, next, repeat] = useWatch({
    control,
    name: ['password', 'newPassword', 'confirmation'],
  });

  const lengthState: RuleState = Password.safeParse(next).success ? 'met' : 'pending';
  const sameAsCurrent = next !== '' && next === current;
  const differentState: RuleState = reused || sameAsCurrent ? 'refused' : 'pending';
  const mismatch = repeat !== '' && next !== repeat;

  const submit = handleSubmit(async (values) => {
    if (pending) return;
    setProblem(null);
    setReused(false);
    setPending(true);

    try {
      await changePassword({ password: values.password, newPassword: values.newPassword });
    } catch (error) {
      setPending(false);
      if (!(error instanceof ApiError)) {
        setProblem(ERROR_MESSAGES.INTERNAL_ERROR);
        return;
      }
      if (error.code === 'INVALID_PASSWORD') {
        // The new password stays: only the one that was wrong is asked for again.
        resetField('password');
        setError('password', { message: TEXT.wrongCurrent });
        setFocus('password');
        return;
      }
      const locked =
        error.code === 'ACCOUNT_LOCKED' ? AccountLockedDetails.safeParse(error.details) : null;
      if (locked?.success) {
        reset(EMPTY);
        onLocked(locked.data.lockedUntil);
        return;
      }
      setReused(error.code === 'PASSWORD_REUSED');
      setProblem(error.code === 'RATE_LIMITED' ? TEXT.rateLimited : error.message);
      return;
    }

    setPending(false);
    reset(EMPTY);
    toast.success(TEXT.success);
    void refreshSessions();
  });

  return (
    <AccountCard
      id="conta-senha"
      title="Senha"
      description="Ao trocar, as outras sessões são encerradas. Esta continua aberta."
    >
      <form onSubmit={(event) => void submit(event)} noValidate>
        <div className="grid grid-cols-2 gap-x-[18px] gap-y-3.5 p-[18px]">
          <div className="col-span-full max-w-[360px]">
            <TextField
              label="Senha atual"
              type="password"
              autoComplete="current-password"
              error={errors.password?.message}
              {...register('password')}
            />
          </div>
          <TextField
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            className="tracking-[0.15em]"
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />
          <TextField
            label="Repita a nova senha"
            type="password"
            autoComplete="new-password"
            className="tracking-[0.15em]"
            error={errors.confirmation?.message}
            aria-invalid={mismatch || undefined}
            {...register('confirmation')}
          />
          <ul aria-label="Requisitos da nova senha" className="flex flex-col gap-1">
            <Rule state={lengthState}>Entre 12 e 128 caracteres</Rule>
            <Rule state={differentState}>Diferente da senha atual</Rule>
          </ul>
          <div>
            {mismatch && !errors.confirmation && (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
              >
                <ErrorMarkIcon size={12} />
                {TEXT.mismatch}
              </p>
            )}
          </div>
          {problem && (
            <p
              role="alert"
              className="col-span-full flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
            >
              <ErrorMarkIcon size={13} className="mt-0.5" />
              {problem}
            </p>
          )}
        </div>
        <div className="flex justify-end rounded-b-lg border-t border-border bg-surface-footer px-[18px] py-3">
          <Button type="submit" loading={pending}>
            Trocar senha
          </Button>
        </div>
      </form>
    </AccountCard>
  );
}
