import { CircleCheckIcon, InfoIcon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { toast as sonnerToast, Toaster as Sonner, type ExternalToast } from 'sonner';

// Mount once, at the app root. The tokens reach Sonner through its own CSS variables.
function Toaster() {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      containerAriaLabel="Notificações"
      icons={{
        success: <CircleCheckIcon aria-hidden className="size-4" />,
        info: <InfoIcon aria-hidden className="size-4" />,
        warning: <TriangleAlertIcon aria-hidden className="size-4" />,
        error: <OctagonXIcon aria-hidden className="size-4" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as CSSProperties
      }
    />
  );
}

// Sonner's region is `aria-live="polite"`, right for success and information. An error needs
// to interrupt, so its title carries role="alert" (assertive).
const toast = {
  success: (message: ReactNode, options?: ExternalToast) => sonnerToast.success(message, options),
  info: (message: ReactNode, options?: ExternalToast) => sonnerToast.info(message, options),
  warning: (message: ReactNode, options?: ExternalToast) => sonnerToast.warning(message, options),
  error: (message: ReactNode, options?: ExternalToast) =>
    sonnerToast.error(<span role="alert">{message}</span>, options),
  dismiss: (id?: string | number) => sonnerToast.dismiss(id),
};

export { toast, Toaster };
