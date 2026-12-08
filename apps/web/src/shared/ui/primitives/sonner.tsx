import type { ReactNode } from 'react';
import { toast as sonnerToast, Toaster as Sonner, type ExternalToast } from 'sonner';

import { CheckMarkIcon, InfoCircleIcon, ToastErrorIcon } from '../icons';

const TOAST_DURATION_MS = 4500;

// Mount once, at the app root: bottom right, 4.5 s, elevation 1, as in the design.
function Toaster() {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      duration={TOAST_DURATION_MS}
      containerAriaLabel="Notificações"
      icons={{
        success: <CheckMarkIcon />,
        error: <ToastErrorIcon />,
        info: <InfoCircleIcon size={16} stroke="var(--dz-text-muted)" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-full min-w-[300px] items-start gap-2.5 rounded-md border border-border-strong bg-surface-3 px-3.5 py-3 text-text shadow-1',
          icon: 'mt-px flex shrink-0',
          content: 'flex-1',
          title: 'text-[13.5px] font-semibold',
          description: 'mt-px text-[12.5px] text-text-muted',
          actionButton: 'text-[13px] font-medium text-text',
          closeButton: 'text-text-muted',
        },
      }}
    />
  );
}

// Sonner's region is `aria-live="polite"`, right for success and information. An error needs
// to interrupt, so its title carries role="alert" (assertive).
const toast = {
  success: (message: ReactNode, options?: ExternalToast) => sonnerToast.success(message, options),
  info: (message: ReactNode, options?: ExternalToast) => sonnerToast.info(message, options),
  error: (message: ReactNode, options?: ExternalToast) =>
    sonnerToast.error(<span role="alert">{message}</span>, options),
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
};

export { toast, Toaster };
