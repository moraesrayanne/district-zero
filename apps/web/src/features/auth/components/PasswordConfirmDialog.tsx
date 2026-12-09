import { AccountLockedDetails } from '@dz/shared';
import { useRef, useState, type ReactNode } from 'react';

import { ApiError } from '@/shared/api/errors';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { TextField } from '@/shared/ui/TextField';

interface PasswordConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'default' | 'danger';
  // Sends the action with the password. Resolving closes the dialog; an ApiError (INVALID_PASSWORD,
  // say) keeps it open with the message, so the person tries again without starting over.
  onConfirm: (password: string) => Promise<void>;
  // Too many wrong passwords: the dialog closes and the screen tells until when (ISO time).
  onLocked: (lockedUntil: string) => void;
  // What the person must see before typing the password (the warning of a removal, say); it sits
  // above the field, inside the same form.
  children?: ReactNode;
  // Keeps the confirm button unavailable besides the empty password (a warning not yet read).
  confirmDisabled?: boolean;
}

// The password again before a sensitive action (AUT-07): the dialog every screen with one uses.
// The password lives only in this state and is cleared when the dialog closes or a try fails.
export function PasswordConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  onLocked,
  children,
  confirmDisabled = false,
  ...dialog
}: PasswordConfirmDialogProps) {
  const [password, setPassword] = useState('');
  const fieldRef = useRef<HTMLInputElement>(null);

  // Every way of closing the dialog passes through here: the field is empty the next time.
  function handleOpenChange(next: boolean) {
    if (!next) setPassword('');
    onOpenChange(next);
  }

  async function confirm() {
    const typed = password;
    try {
      await onConfirm(typed);
    } catch (error) {
      setPassword('');
      fieldRef.current?.focus();
      const locked =
        error instanceof ApiError && error.code === 'ACCOUNT_LOCKED'
          ? AccountLockedDetails.safeParse(error.details)
          : undefined;
      if (!locked?.success) throw error;
      onLocked(locked.data.lockedUntil);
    }
  }

  return (
    <ConfirmDialog
      {...dialog}
      open={open}
      onOpenChange={handleOpenChange}
      onConfirm={confirm}
      initialFocusRef={fieldRef}
      confirmDisabled={password === '' || confirmDisabled}
      submitOnEnter
    >
      {children}
      <TextField
        ref={fieldRef}
        label="Sua senha"
        type="password"
        name="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
    </ConfirmDialog>
  );
}
