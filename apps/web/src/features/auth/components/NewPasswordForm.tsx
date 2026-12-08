import { zodResolver } from '@hookform/resolvers/zod';
import { Password } from '@dz/shared';
import { useEffect, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { ApiError } from '@/shared/api/errors';
import { Button } from '@/shared/ui/primitives/button';
import { TextField } from '@/shared/ui/TextField';
import { ErrorMarkIcon } from '@/shared/ui/icons';
import { cn } from '@/shared/utils/cn';

import { useFirstAccessPassword } from '../hooks/useFirstAccessPassword';
import { FIRST_ACCESS_TEXT, passwordErrorMessage } from '../messages';
import { FormAlert } from './FormAlert';

const FormValues = z
  .object({ newPassword: z.string(), confirmation: z.string() })
  .superRefine((values, context) => {
    if (!Password.safeParse(values.newPassword).success) {
      context.addIssue({
        code: 'custom',
        path: ['newPassword'],
        message: FIRST_ACCESS_TEXT.passwordLength,
      });
      return;
    }
    if (values.confirmation !== values.newPassword) {
      context.addIssue({
        code: 'custom',
        path: ['confirmation'],
        message: FIRST_ACCESS_TEXT.passwordMismatch,
      });
    }
  });
type FormValues = z.infer<typeof FormValues>;

type RuleState = 'pending' | 'met' | 'refused';

const MARK_STATE_LABEL: Record<RuleState, string> = {
  pending: '(pendente)',
  met: '(ok)',
  refused: '(recusada)',
};

function RuleMark({ state }: { state: RuleState }) {
  if (state === 'refused') return <ErrorMarkIcon size={14} />;
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className="flex-none">
      <circle
        cx="7"
        cy="7"
        r="6"
        fill={state === 'met' ? 'var(--dz-state-on)' : 'none'}
        stroke={state === 'met' ? 'var(--dz-state-on)' : 'var(--dz-text-subtle)'}
        strokeWidth="1.2"
      />
      {state === 'met' && (
        <path d="M4.3 7.2l1.8 1.8 3.6-3.8" fill="none" stroke="var(--dz-bg)" strokeWidth="1.6" />
      )}
    </svg>
  );
}

function Rule({ state, children }: { state: RuleState; children: string }) {
  return (
    <li
      className={cn(
        'flex items-center gap-2 text-[13px]',
        state === 'met' && 'text-text',
        state === 'pending' && 'text-text-muted',
        state === 'refused' && 'text-state-fault-fg',
      )}
    >
      <RuleMark state={state} />
      {children}
      <span className="sr-only">{MARK_STATE_LABEL[state]}</span>
    </li>
  );
}

interface NewPasswordFormProps {
  redirect: string | undefined;
  // The API says the session is no longer on this step (done in another tab, or it ended).
  onWrongStep: () => void;
  onSessionEnded: () => void;
}

// Step 1 of the first access: a password only the person knows. The rules are in sight before
// anything is typed, as in the design.
export function NewPasswordForm({ redirect, onWrongStep, onSessionEnded }: NewPasswordFormProps) {
  const alertId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [reused, setReused] = useState(false);
  const { submit: sendPassword, isPending } = useFirstAccessPassword(redirect);
  const {
    register,
    handleSubmit,
    control,
    setFocus,
    resetField,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(FormValues),
    defaultValues: { newPassword: '', confirmation: '' },
  });
  const typed = useWatch({ control, name: 'newPassword' });

  useEffect(() => {
    setFocus('newPassword');
  }, [setFocus]);

  const lengthOk = Password.safeParse(typed).success;
  const lengthState: RuleState = lengthOk ? 'met' : 'pending';
  const reuseState: RuleState = reused ? 'refused' : 'pending';

  const submit = handleSubmit(async (values) => {
    if (isPending) return;
    setProblem(null);
    setReused(false);

    try {
      await sendPassword(values.newPassword);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHORIZED') return onSessionEnded();
      if (error instanceof ApiError && error.code === 'CONFLICT') return onWrongStep();
      setReused(error instanceof ApiError && error.code === 'PASSWORD_REUSED');
      setProblem(passwordErrorMessage(error));
      resetField('confirmation');
      setFocus('newPassword');
    }
  });

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-3.5">
      <TextField
        size="lg"
        label="Nova senha"
        type="password"
        autoComplete="new-password"
        className="tracking-[0.15em]"
        aria-invalid={problem !== null || undefined}
        aria-describedby={problem ? alertId : undefined}
        error={errors.newPassword?.message}
        {...register('newPassword')}
      />
      <ul aria-label="Regras da senha" className="flex flex-col gap-[5px]">
        <Rule state={lengthState}>Entre 12 e 128 caracteres</Rule>
        <Rule state={reuseState}>Diferente da senha temporária</Rule>
      </ul>
      <TextField
        size="lg"
        label="Repita a nova senha"
        type="password"
        autoComplete="new-password"
        className="tracking-[0.15em]"
        error={errors.confirmation?.message}
        {...register('confirmation')}
      />
      {problem && <FormAlert id={alertId}>{problem}</FormAlert>}
      <Button type="submit" loading={isPending} className="h-11 w-full rounded-[9px] text-[14.5px]">
        Salvar e continuar
      </Button>
    </form>
  );
}
