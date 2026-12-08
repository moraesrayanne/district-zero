import { useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { ShellFooterContext } from './shell-footer-context';

// What a screen puts in the fixed footer of the phone (the power button of the Painel, say). The
// shell owns the footer so it stays outside the scrolling area; on a computer it does not exist.
export function ShellFooter({ children }: { children: ReactNode }) {
  const footer = useContext(ShellFooterContext);
  if (!footer) return null;
  return createPortal(children, footer);
}
