import { zodResolver } from '@hookform/resolvers/zod';
import { AccountLockedDetails, LoginBody } from '@dz/shared';
import { useEffect, useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiError, ERROR_MESSAGES } from '@/shared/api/errors';
import { Button } from '@/shared/ui/primitives/button';
import { TextField } from '@/shared/ui/TextField';

import { useLogin } from '../hooks/useLogin';
import { LOGIN_TEXT, loginErrorMessage } from '../messages';
import { FormAlert } from './FormAlert';

// Only what a person can forget to fill in. Whether the user and password exist is the API's
// answer, and it is the same for both (AUT-06).
const FormValues = z.object({
  username: z.string().trim().min(1, LOGIN_TEXT.usernameRequired),
  password: z.string().min(1, LOGIN_TEXT.passwordRequired),
});
type FormValues = z.infer<typeof FormValues>;

interface LoginFormProps {
  redirect: string | undefined;
  // The API says the account is locked until this time (ISO).
  onLocked: (lockedUntil: string) => void;
}

export function LoginForm({ redirect, onLocked }: LoginFormProps) {
  const alertId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const { submit: sendLogin, isPending } = useLogin(redirect);
  const {
    register,
    handleSubmit,
    resetField,
    setFocus,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(FormValues),
    defaultValues: { username: '', password: '' },
  });

  useEffect(() => {
    setFocus('username');
  }, [setFocus]);

  // The password is cleared and focused again; the user stays, so only one thing needs retyping.
  function failWith(message: string) {
    setProblem(message);
    resetField('password');
    setFocus('password');
  }

  const submit = handleSubmit(async (values) => {
    if (isPending) return;
    setProblem(null);

    const body = LoginBody.safeParse({ username: values.username, password: values.password });
    // A name or password the API would never accept gets the same answer as a wrong one.
    if (!body.success) return failWith(ERROR_MESSAGES.INVALID_CREDENTIALS);

    try {
      await sendLogin(body.data);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ACCOUNT_LOCKED') {
        const details = AccountLockedDetails.safeParse(error.details);
        if (details.success) return onLocked(details.data.lockedUntil);
      }
      failWith(loginErrorMessage(error));
    }
  });

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-3.5">
      <TextField
        size="lg"
        label="Usuário"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        error={errors.username?.message}
        {...register('username')}
      />
      <TextField
        size="lg"
        label="Senha"
        type="password"
        autoComplete="current-password"
        className="tracking-[0.15em]"
        aria-invalid={problem !== null || errors.password !== undefined || undefined}
        aria-describedby={problem ? alertId : undefined}
        error={errors.password?.message}
        {...register('password')}
      />
      {problem && <FormAlert id={alertId}>{problem}</FormAlert>}
      <Button
        type="submit"
        loading={isPending}
        className="mt-1 h-11 w-full rounded-[9px] text-[14.5px]"
      >
        Entrar
      </Button>
      <p className="text-[12.5px] leading-normal text-text-muted">
        Não há cadastro nem recuperação de senha por aqui. As contas são criadas e redefinidas por
        comando no servidor.
      </p>
    </form>
  );
}
