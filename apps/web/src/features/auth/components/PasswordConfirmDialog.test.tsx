import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api/errors';
import { axe } from '@/test/axe';
import { renderWithProviders } from '@/test/render';

import { PasswordConfirmDialog } from './PasswordConfirmDialog';

const LOCKED_UNTIL = '2026-12-09T15:30:00.000Z';

interface HarnessProps {
  onConfirm: (password: string) => Promise<void>;
  onLocked?: (lockedUntil: string) => void;
  confirmDisabled?: boolean;
  notice?: string;
}

function Harness({ onConfirm, onLocked = vi.fn(), confirmDisabled, notice }: HarnessProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Abrir
      </button>
      <PasswordConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Confirme sua senha"
        description="Para continuar, digite sua senha."
        confirmLabel="Continuar"
        onConfirm={onConfirm}
        onLocked={onLocked}
        confirmDisabled={confirmDisabled}
      >
        {notice && <p>{notice}</p>}
      </PasswordConfirmDialog>
    </>
  );
}

async function open(props: HarnessProps) {
  const user = userEvent.setup();
  await renderWithProviders(<Harness {...props} />);
  await user.click(screen.getByRole('button', { name: 'Abrir' }));
  const dialog = await screen.findByRole('dialog', { name: 'Confirme sua senha' });
  return { user, dialog };
}

describe('PasswordConfirmDialog', () => {
  it('starts with the focus on the password field, which the browser may fill in', async () => {
    const { dialog } = await open({ onConfirm: vi.fn() });

    const field = within(dialog).getByLabelText('Sua senha');
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'current-password');
  });

  it('does nothing while the field is empty', async () => {
    const onConfirm = vi.fn();
    const { user, dialog } = await open({ onConfirm });

    const button = within(dialog).getByRole('button', { name: 'Continuar' });
    await user.click(button);
    await user.keyboard('{Enter}');

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('shows what the screen put above the field and keeps the button unavailable while it asks to', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const { user, dialog } = await open({
      onConfirm,
      confirmDisabled: true,
      notice: 'Isto apaga coisas.',
    });

    expect(within(dialog).getByText('Isto apaga coisas.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Sua senha'), 'my-passphrase{Enter}');

    expect(within(dialog).getByRole('button', { name: 'Continuar' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('sends the password with Enter and closes when it resolves', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const { user, dialog } = await open({ onConfirm });

    await user.type(within(dialog).getByLabelText('Sua senha'), 'my-passphrase{Enter}');

    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('my-passphrase');
    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('sends the password with the button too', async () => {
    const onConfirm = vi.fn(() => Promise.resolve());
    const { user, dialog } = await open({ onConfirm });

    await user.type(within(dialog).getByLabelText('Sua senha'), 'my-passphrase');
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('my-passphrase');
  });

  it('stays open with the message and an empty field when the password is wrong', async () => {
    const onConfirm = vi.fn(() => Promise.reject(new ApiError(403, 'INVALID_PASSWORD')));
    const { user, dialog } = await open({ onConfirm });

    await user.type(within(dialog).getByLabelText('Sua senha'), 'wrong-passphrase');
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Senha incorreta.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Sua senha')).toHaveValue('');
    expect(within(dialog).getByLabelText('Sua senha')).toHaveFocus();
  });

  it('closes and tells the screen until when the account is locked', async () => {
    const onLocked = vi.fn();
    const onConfirm = vi.fn(() =>
      Promise.reject(new ApiError(423, 'ACCOUNT_LOCKED', { lockedUntil: LOCKED_UNTIL })),
    );
    const { user, dialog } = await open({ onConfirm, onLocked });

    await user.type(within(dialog).getByLabelText('Sua senha'), 'wrong-passphrase{Enter}');

    await vi.waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onLocked).toHaveBeenCalledExactlyOnceWith(LOCKED_UNTIL);
  });

  it('shows the message and stays open when the lock comes without a valid time', async () => {
    const onLocked = vi.fn();
    const onConfirm = vi.fn(() => Promise.reject(new ApiError(423, 'ACCOUNT_LOCKED', {})));
    const { user, dialog } = await open({ onConfirm, onLocked });

    await user.type(within(dialog).getByLabelText('Sua senha'), 'wrong-passphrase{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Muitas tentativas');
    expect(onLocked).not.toHaveBeenCalled();
  });

  it('clears the field when the dialog closes, so the next time it is empty', async () => {
    const { user, dialog } = await open({ onConfirm: vi.fn() });
    await user.type(within(dialog).getByLabelText('Sua senha'), 'left-in-the-field');

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    expect(await screen.findByLabelText('Sua senha')).toHaveValue('');
  });

  it('has no accessibility violations', async () => {
    const { dialog } = await open({ onConfirm: vi.fn() });

    expect(await axe(dialog)).toHaveNoViolations();
  });
});
