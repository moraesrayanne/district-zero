import { useRef } from 'react';

import { ROLE_LABELS, useLogout, useRole } from '@/features/auth';
import { MonitorIcon } from '@/shared/ui/icons';
import { Button } from '@/shared/ui/primitives/button';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/shared/ui/primitives/drawer';

interface AccountSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  username: string;
}

// The avatar menu of the phone: who is signed in, where the account settings live, and Sair.
// Password, 2FA and sessions are desktop-only areas, so the sheet only says where they are.
export function AccountSheet({ open, onOpenChange, username }: AccountSheetProps) {
  const { signOut, isSigningOut } = useLogout();
  const role = useRole();
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
      >
        <DrawerHeader>
          <DrawerTitle>Sua conta</DrawerTitle>
          <DrawerDescription className="sr-only">
            Quem está conectado e como sair.
          </DrawerDescription>
        </DrawerHeader>
        <div className="flex items-center gap-3 rounded-lg border border-border px-3.5 py-3">
          <span
            aria-hidden
            className="grid size-10 place-items-center rounded-full bg-avatar text-base font-semibold"
          >
            {username.charAt(0).toUpperCase()}
          </span>
          <div>
            <p className="text-base font-semibold">{username}</p>
            <p className="text-[13.5px] text-text-muted">
              {role && `${ROLE_LABELS[role]} · `}sessão neste celular
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 text-[13.5px] leading-[1.5] text-text-muted">
          <MonitorIcon size={16} className="mt-0.5 flex-none" />
          <p>Senha, 2FA e sessões ficam em Conta, no computador.</p>
        </div>
        <DrawerFooter>
          <Button size="lg" variant="danger" loading={isSigningOut} onClick={signOut}>
            Sair
          </Button>
          <DrawerClose asChild>
            <Button ref={cancelRef} size="lg" variant="secondary">
              Cancelar
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
