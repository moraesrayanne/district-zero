import { CircleAlertIcon, LoaderCircleIcon } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';

import { isApiError } from '@/shared/api/errors';
import { useIsMobile } from '@/shared/hooks/useIsMobile';

import { Button } from './primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './primitives/dialog';
import { DrawerContent } from './primitives/drawer';

const GENERIC_ERROR = 'Não foi possível concluir a ação. Tente de novo.';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'normal' | 'destructive';
  // The dialog closes when it resolves and stays open, showing the error, when it rejects.
  onConfirm: () => void | Promise<void>;
  children?: ReactNode;
}

type ConfirmContentProps = Omit<ConfirmDialogProps, 'open'>;

function errorMessage(error: unknown): string {
  return isApiError(error) ? error.message : GENERIC_ERROR;
}

function ConfirmContent({
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'normal',
  onConfirm,
  children,
}: ConfirmContentProps) {
  const isMobile = useIsMobile();
  const Content = isMobile ? DrawerContent : DialogContent;
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Radix returns the focus to its own trigger, which does not exist when the parent owns `open`.
  const [opener] = useState(() => document.activeElement);
  // The state alone would still be stale on a second click made before the re-render.
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    if (pendingRef.current) return;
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

  return (
    <Content
      showCloseButton={false}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancelRef.current?.focus();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (opener instanceof HTMLElement) opener.focus();
      }}
      onInteractOutside={(event) => {
        if (pendingRef.current) event.preventDefault();
      }}
      onEscapeKeyDown={(event) => {
        if (pendingRef.current) event.preventDefault();
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
      {error && (
        <p role="alert" className="flex items-start gap-2 text-sm text-state-failed">
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          ref={cancelRef}
          variant="secondary"
          aria-disabled={pending || undefined}
          onClick={handleCancel}
        >
          {cancelLabel}
        </Button>
        <Button
          variant={tone === 'destructive' ? 'destructive' : 'primary'}
          aria-disabled={pending || undefined}
          aria-busy={pending || undefined}
          onClick={() => void handleConfirm()}
        >
          {pending && (
            <LoaderCircleIcon aria-hidden className="animate-spin motion-reduce:animate-none" />
          )}
          {confirmLabel}
        </Button>
      </DialogFooter>
    </Content>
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
export type { ConfirmDialogProps };
