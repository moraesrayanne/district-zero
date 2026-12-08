import { useRef, useState, type FormEvent, type ReactNode } from 'react';

import { ErrorMarkIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';
import { TextField } from '@/shared/ui/TextField';
import { cn } from '@/shared/utils/cn';

import { useAccountActions } from '../hooks/useAccount';

import { AccountCard } from './AccountCard';

const MIN_LENGTH = 12;

function Rule({ met, children }: { met: boolean; children: ReactNode }) {
  return (
    <li
      className={cn('flex items-center gap-2 text-[12.5px]', met ? 'text-text' : 'text-text-muted')}
    >
      <svg aria-hidden width="13" height="13" viewBox="0 0 14 14" className="flex-none">
        <circle
          cx="7"
          cy="7"
          r="6"
          fill={met ? 'var(--dz-state-on)' : 'none'}
          stroke={met ? 'var(--dz-state-on)' : 'var(--dz-text-subtle)'}
          strokeWidth="1.2"
        />
        {met && (
          <path d="M4.3 7.2l1.8 1.8 3.6-3.8" fill="none" stroke="var(--dz-bg)" strokeWidth="1.6" />
        )}
      </svg>
      {children}
      <span className="sr-only">{met ? ': cumprido' : ': falta cumprir'}</span>
    </li>
  );
}

// Password change (DZ Conta): the current password, the new one twice, and the two rules the new
// one must meet. The rules answer while the person types; nothing is sent until the button.
export function PasswordCard({ changedAt }: { changedAt: string }) {
  const { changePassword } = useAccountActions();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  const repeatRef = useRef<HTMLInputElement>(null);

  const longEnough = next.length >= MIN_LENGTH;
  const hasDigit = /\d/.test(next);
  const mismatch = repeat.length > 0 && next !== repeat;

  // Sends focus to the first field that still needs something.
  const firstPending = () => {
    if (!current) return currentRef.current;
    if (!longEnough || !hasDigit) return nextRef.current;
    if (!repeat || mismatch) return repeatRef.current;
    return null;
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const pending = firstPending();
    if (pending) {
      pending.focus();
      return;
    }
    changePassword.mutate(
      { currentPassword: current, newPassword: next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          setRepeat('');
          toast.success('Senha trocada');
        },
      },
    );
  };

  return (
    <AccountCard
      id="conta-senha"
      title="Senha"
      description={`Trocada pela última vez em ${changedAt}`}
    >
      <form onSubmit={submit} noValidate>
        <div className="grid grid-cols-2 gap-x-[18px] gap-y-3.5 p-[18px]">
          <div className="col-span-full max-w-[360px]">
            <TextField
              ref={currentRef}
              label="Senha atual"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => {
                setCurrent(event.target.value);
              }}
            />
          </div>
          <TextField
            ref={nextRef}
            label="Nova senha"
            type="password"
            autoComplete="new-password"
            className="tracking-[0.15em]"
            value={next}
            onChange={(event) => {
              setNext(event.target.value);
            }}
          />
          <TextField
            ref={repeatRef}
            label="Repita a nova senha"
            type="password"
            autoComplete="new-password"
            className="tracking-[0.15em]"
            aria-invalid={mismatch || undefined}
            aria-describedby={mismatch ? 'conta-senha-diferente' : undefined}
            value={repeat}
            onChange={(event) => {
              setRepeat(event.target.value);
            }}
          />
          <ul aria-label="Requisitos da nova senha" className="flex flex-col gap-1">
            <Rule met={longEnough}>Pelo menos 12 caracteres</Rule>
            <Rule met={hasDigit}>Pelo menos um número</Rule>
          </ul>
          <div>
            {mismatch && (
              <p
                id="conta-senha-diferente"
                role="alert"
                className="flex items-center gap-1.5 text-[12.5px] font-medium text-state-fault-fg"
              >
                <ErrorMarkIcon size={12} />
                As senhas não são iguais.
              </p>
            )}
          </div>
        </div>
        <div className="flex justify-end rounded-b-lg border-t border-border bg-surface-footer px-[18px] py-3">
          <Button type="submit" loading={changePassword.isPending}>
            Trocar senha
          </Button>
        </div>
      </form>
    </AccountCard>
  );
}
