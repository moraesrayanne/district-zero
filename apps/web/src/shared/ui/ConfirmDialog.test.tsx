import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api/errors';
import { axe } from '@/test/axe';
import { installMatchMedia } from '@/test/match-media';

import { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog';

type Overrides = Partial<Omit<ConfirmDialogProps, 'open' | 'onOpenChange'>>;

function Harness({ onConfirm, ...overrides }: Overrides) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button onClick={() => setOpen(true)}>Abrir</button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Desligar o servidor?"
        description="Quem está jogando será desconectado."
        confirmLabel="Desligar"
        onConfirm={onConfirm ?? (() => undefined)}
        {...overrides}
      />
    </>
  );
}

async function openDialog(overrides: Overrides = {}) {
  const user = userEvent.setup();
  render(<Harness {...overrides} />);
  await user.click(screen.getByRole('button', { name: 'Abrir' }));
  const dialog = await screen.findByRole('dialog', { name: 'Desligar o servidor?' });
  return { user, dialog };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe.each([
  ['computer', 1280],
  ['phone', 375],
])('ConfirmDialog on a %s', (_screen, width) => {
  function useScreen() {
    installMatchMedia(width);
  }

  it('opens with the title, the description and the focus on the safe action', async () => {
    useScreen();
    const { dialog } = await openDialog();

    expect(dialog).toHaveAccessibleDescription('Quem está jogando será desconectado.');
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  });

  it('keeps the focus on Cancel even when the extra content has a field', async () => {
    useScreen();
    await openDialog({ children: <input aria-label="Senha" type="password" /> });

    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  });

  it('closes with Esc and gives the focus back to what opened it', async () => {
    useScreen();
    const { user } = await openDialog();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus();
    });
  });

  it('closes with Cancel without confirming', async () => {
    useScreen();
    const onConfirm = vi.fn();
    const { user } = await openDialog({ onConfirm });

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('confirms once and closes when onConfirm resolves', async () => {
    useScreen();
    const onConfirm = vi.fn();
    const { user } = await openDialog({ onConfirm });

    await user.click(screen.getByRole('button', { name: 'Desligar' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('shows the loading state and calls onConfirm once on a double click', async () => {
    useScreen();
    const pending = deferred();
    const onConfirm = vi.fn(() => pending.promise);
    const { user } = await openDialog({ onConfirm });
    const confirm = screen.getByRole('button', { name: 'Desligar' });

    await user.dblClick(confirm);

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    expect(confirm).toHaveAttribute('aria-disabled', 'true');

    pending.resolve();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('refuses to close while the confirmation is in flight', async () => {
    useScreen();
    const pending = deferred();
    const { user, dialog } = await openDialog({ onConfirm: () => pending.promise });

    await user.click(screen.getByRole('button', { name: 'Desligar' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(dialog).toBeInTheDocument();

    pending.resolve();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('stays open and shows the error inside when onConfirm fails', async () => {
    useScreen();
    const onConfirm = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new ApiError(503, 'CONTROLLER_UNAVAILABLE'))
      .mockResolvedValueOnce(undefined);
    const { user, dialog } = await openDialog({ onConfirm });

    await user.click(screen.getByRole('button', { name: 'Desligar' }));

    const alert = await screen.findByRole('alert');
    expect(dialog).toContainElement(alert);
    expect(alert).toHaveTextContent('Não conseguimos falar com o servidor do jogo.');
    expect(screen.getByRole('button', { name: 'Desligar' })).not.toHaveAttribute('aria-busy');

    await user.click(screen.getByRole('button', { name: 'Desligar' }));

    expect(onConfirm).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('uses a generic message for an error that is not from the API', async () => {
    useScreen();
    const { user } = await openDialog({ onConfirm: () => Promise.reject(new Error('boom')) });

    await user.click(screen.getByRole('button', { name: 'Desligar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir a ação.');
  });

  it('stays open while the parent keeps it open, whatever the server state does', async () => {
    useScreen();
    const { rerender } = render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Desligar o servidor?"
        description="Quem está jogando será desconectado."
        confirmLabel="Desligar"
        onConfirm={() => undefined}
      />,
    );
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    rerender(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Desligar o servidor?"
        description="Outra pessoa já desligou."
        confirmLabel="Desligar"
        onConfirm={() => undefined}
      />,
    );

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Outra pessoa já desligou.');
  });

  it('uses the solid red style only for the danger tone', async () => {
    useScreen();
    const user = userEvent.setup();
    const { unmount } = render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        tone="danger"
        title="Excluir?"
        description="Não dá para desfazer."
        confirmLabel="Excluir"
        onConfirm={() => undefined}
      />,
    );
    expect(await screen.findByRole('button', { name: 'Excluir' })).toHaveClass(
      'text-danger-solid-fg',
    );
    unmount();
    void user;

    render(
      <ConfirmDialog
        open
        onOpenChange={() => undefined}
        title="Ligar?"
        description="O servidor vai iniciar."
        confirmLabel="Ligar"
        onConfirm={() => undefined}
      />,
    );
    expect(await screen.findByRole('button', { name: 'Ligar' })).toHaveClass('bg-primary');
  });

  it('has no accessibility violations', async () => {
    useScreen();
    const { dialog } = await openDialog({ children: <input aria-label="Senha" type="password" /> });

    expect(await axe(dialog)).toHaveNoViolations();
  });
});

describe('ConfirmDialog layout', () => {
  it('is a bottom sheet on a phone', async () => {
    installMatchMedia(375);
    const { dialog } = await openDialog();

    expect(dialog).toHaveAttribute('data-slot', 'drawer-content');
  });

  it('is a centered dialog on a computer', async () => {
    installMatchMedia(1280);
    const { dialog } = await openDialog();

    expect(dialog).toHaveAttribute('data-slot', 'dialog-content');
  });
});

describe('ConfirmDialog with a field', () => {
  function WithField(props: Pick<ConfirmDialogProps, 'onConfirm' | 'confirmDisabled'>) {
    const fieldRef = useRef<HTMLInputElement>(null);
    return (
      <Harness initialFocusRef={fieldRef} submitOnEnter {...props}>
        <input ref={fieldRef} aria-label="Campo" />
      </Harness>
    );
  }

  async function openWithField(props: Parameters<typeof WithField>[0]) {
    const user = userEvent.setup();
    render(<WithField {...props} />);
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Desligar o servidor?' });
    return { user, dialog };
  }

  it('gives the focus to the field instead of Cancel when asked to', async () => {
    await openWithField({ onConfirm: vi.fn() });

    expect(screen.getByRole('textbox', { name: 'Campo' })).toHaveFocus();
  });

  it('confirms with Enter inside the field', async () => {
    const onConfirm = vi.fn();
    const { user } = await openWithField({ onConfirm });

    await user.type(screen.getByRole('textbox', { name: 'Campo' }), 'x{Enter}');

    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('keeps the confirm button reachable but inert while it is disabled, with Enter and click', async () => {
    const onConfirm = vi.fn();
    const { user, dialog } = await openWithField({ onConfirm, confirmDisabled: true });

    const button = within(dialog).getByRole('button', { name: 'Desligar' });
    await user.click(button);
    await user.type(screen.getByRole('textbox', { name: 'Campo' }), '{Enter}');

    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
