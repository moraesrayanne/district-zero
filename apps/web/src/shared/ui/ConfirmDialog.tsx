import { useRef, useState, type ReactNode, type RefObject } from 'react';

import { isApiError } from '@/shared/api/errors';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { cn } from '@/shared/utils/cn';

import { ErrorMarkIcon } from './icons';
import { Button } from './primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './primitives/dialog';
import {
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from './primitives/drawer';

const STALE_TEXT = 'O estado do servidor mudou.';
const GENERIC_ERROR = 'Não foi possível concluir a ação. Tente de novo.';

// The confirm button of a dangerous action is a solid red, unlike the tinted "danger" button.
const SOLID_DANGER =
  'bg-danger text-danger-solid-fg available:hover:bg-danger/90 available:hover:text-danger-solid-fg';

interface ConfirmPlayer {
  name: string;
  // How long they have been playing, already formatted ("1 h 02", "41 min").
  time: string;
}

interface ConfirmPendingItem {
  who: string;
  text: string;
  // The change belongs to another administrator: the person confirming is told so.
  notMine?: boolean;
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  // Extra classes for the confirm button, for the action that has a color of its own (starting
  // the server is green).
  confirmClassName?: string;
  // Who is playing right now: listed so the person sees who will be disconnected.
  players?: ConfirmPlayer[];
  // The pending changes that the action will apply, with their authors.
  pendingItems?: ConfirmPendingItem[];
  // The dialog closes when it resolves and stays open, showing the error, when it rejects.
  onConfirm: () => void | Promise<void>;
  // What the dialog was about changed while it was open (another administrator already stopped the
  // server): it says so and only offers to close, so nobody confirms something that no longer holds.
  stale?: boolean;
  // A field of `children` that takes the focus when the dialog opens, instead of Cancel (a dialog
  // that asks for a password).
  initialFocusRef?: RefObject<HTMLElement | null>;
  // The confirm button stays reachable but does nothing (the field of `children` is empty).
  confirmDisabled?: boolean;
  // Enter inside `children` confirms, as the button does.
  submitOnEnter?: boolean;
  children?: ReactNode;
}

type ConfirmContentProps = Omit<ConfirmDialogProps, 'open'>;

function errorMessage(error: unknown): string {
  return isApiError(error) ? error.message : GENERIC_ERROR;
}

function Avatar({ name, className }: { name: string; className: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-avatar font-semibold',
        className,
      )}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function PlayerList({ players, mobile }: { players: ConfirmPlayer[]; mobile: boolean }) {
  return (
    <ul
      aria-label="Jogadores online"
      className={cn(
        'divide-y divide-border overflow-hidden border border-border',
        mobile ? 'rounded-lg' : 'mx-[22px] mt-3 rounded-md',
      )}
    >
      {players.map(({ name, time }) => (
        <li
          key={name}
          className={cn(
            'flex items-center gap-2.5 font-medium',
            mobile ? 'px-3.5 py-3 text-[15px]' : 'px-3 py-2.5 text-[13.5px]',
          )}
        >
          <Avatar name={name} className={mobile ? 'size-[26px] text-xs' : 'size-6 text-[11px]'} />
          {name}
          <span
            className={cn(
              'ml-auto font-mono font-normal text-text-muted',
              mobile ? 'text-[12.5px]' : 'text-xs',
            )}
          >
            {mobile ? `há ${time}` : `jogando há ${time}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PendingList({ items, mobile }: { items: ConfirmPendingItem[]; mobile: boolean }) {
  if (mobile) {
    return (
      <div className="flex gap-2.5 rounded-lg border border-mark-changed-border bg-mark-changed-bg px-3.5 py-3 text-sm leading-[1.45]">
        <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-mark-changed" />
        <span>
          Vai aplicar:{' '}
          <b className="font-semibold">
            {items.map(({ who, text }) => `${who} ${text}`).join(' e ')}.
          </b>
        </span>
      </div>
    );
  }

  return (
    <div className="mx-[22px] mt-3">
      <p className="mb-1.5 text-[12.5px] font-medium text-text-muted">
        Ao ligar de novo, vai aplicar:
      </p>
      <ul className="divide-y divide-pending-divider rounded-md border border-mark-changed-border bg-mark-changed-bg">
        {items.map(({ who, text, notMine }) => (
          <li key={`${who}-${text}`} className="flex items-center gap-2.5 px-3 py-2.5 text-[13px]">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-mark-changed" />
            <span>
              <b className="font-semibold">{who}</b> {text}
            </span>
            {notMine && (
              <span className="ml-auto rounded-pill border border-mark-changed-border px-[7px] py-0.5 text-[11.5px] font-medium text-pending-text">
                não é sua
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ConfirmContent({
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'default',
  confirmClassName,
  players,
  pendingItems,
  onConfirm,
  stale = false,
  initialFocusRef,
  confirmDisabled = false,
  submitOnEnter = false,
  children,
}: ConfirmContentProps) {
  const isMobile = useIsMobile();
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Radix returns the focus to its own trigger, which does not exist when the parent owns `open`.
  const [opener] = useState(() => document.activeElement);
  // The state alone would still be stale on a second click made before the re-render.
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (pendingRef.current || confirmDisabled) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);

    try {
      await onConfirm();
    } catch (caught) {
      setError(errorMessage(caught));
      pendingRef.current = false;
      setPending(false);
      return;
    }

    pendingRef.current = false;
    setPending(false);
    onOpenChange(false);
  }

  function handleCancel() {
    if (pendingRef.current) return;
    onOpenChange(false);
  }

  const contentProps = {
    onOpenAutoFocus: (event: Event) => {
      event.preventDefault();
      (initialFocusRef?.current ?? cancelRef.current)?.focus();
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (opener instanceof HTMLElement) opener.focus();
    },
    onInteractOutside: (event: Event) => {
      if (pendingRef.current) event.preventDefault();
    },
    onEscapeKeyDown: (event: KeyboardEvent) => {
      if (pendingRef.current) event.preventDefault();
    },
  };

  const size = isMobile ? 'lg' : 'md';
  const confirmButton = stale ? (
    <Button ref={cancelRef} size={size} variant="secondary" onClick={() => onOpenChange(false)}>
      Fechar
    </Button>
  ) : (
    <Button
      size={size}
      variant={tone === 'danger' ? 'danger' : 'primary'}
      className={cn(tone === 'danger' && SOLID_DANGER, confirmClassName)}
      aria-disabled={pending || confirmDisabled || undefined}
      loading={pending}
      onClick={() => void handleConfirm()}
    >
      {confirmLabel}
    </Button>
  );
  const cancelButton = stale ? null : (
    <Button
      ref={cancelRef}
      size={size}
      variant="secondary"
      className={isMobile ? 'font-medium' : undefined}
      aria-disabled={pending || undefined}
      onClick={handleCancel}
    >
      {cancelLabel}
    </Button>
  );
  const errorLine = error && (
    <p
      role="alert"
      className={cn(
        'flex items-start gap-1.5 text-[12.5px] font-medium text-state-fault-fg',
        !isMobile && 'mx-[22px] mt-3',
      )}
    >
      <ErrorMarkIcon size={13} className="mt-0.5" />
      {error}
    </p>
  );

  // With `submitOnEnter` the children are a form, so Enter in a field confirms.
  const body =
    children && submitOnEnter ? (
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void handleConfirm();
        }}
      >
        {children}
      </form>
    ) : (
      children
    );

  if (isMobile) {
    return (
      <DrawerContent {...contentProps}>
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerDescription>{stale ? STALE_TEXT : description}</DrawerDescription>
        </DrawerHeader>
        {players && players.length > 0 && <PlayerList players={players} mobile />}
        {pendingItems && pendingItems.length > 0 && <PendingList items={pendingItems} mobile />}
        {body}
        {errorLine}
        <DrawerFooter>
          {confirmButton}
          {cancelButton}
        </DrawerFooter>
      </DrawerContent>
    );
  }

  return (
    <DialogContent {...contentProps}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{stale ? STALE_TEXT : description}</DialogDescription>
      </DialogHeader>
      {players && players.length > 0 && <PlayerList players={players} mobile={false} />}
      {pendingItems && pendingItems.length > 0 && (
        <PendingList items={pendingItems} mobile={false} />
      )}
      {children && <div className="mx-[22px] mt-3">{body}</div>}
      {errorLine}
      <DialogFooter>
        {cancelButton}
        {confirmButton}
      </DialogFooter>
    </DialogContent>
  );
}

// A computer gets a dialog and a phone gets a bottom sheet, with the same behavior: the focus
// starts on the safe action, Esc and Cancel close, and a confirmation in flight blocks both.
function ConfirmDialog({ open, onOpenChange, ...content }: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <ConfirmContent onOpenChange={onOpenChange} {...content} />}
    </Dialog>
  );
}

export { ConfirmDialog };
export type { ConfirmDialogProps, ConfirmPendingItem, ConfirmPlayer };
