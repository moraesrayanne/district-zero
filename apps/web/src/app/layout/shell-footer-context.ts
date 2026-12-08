import { createContext } from 'react';

// The element of the phone footer, once the shell has mounted it. Null on a computer.
export const ShellFooterContext = createContext<HTMLElement | null>(null);
