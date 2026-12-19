import { Dialog as DialogPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';

import { cn } from '@/shared/utils/cn';

import { Dialog, DialogClose, DialogOverlay, DialogTrigger } from './dialog';

// A bottom sheet built on the Radix Dialog: the shadcn Drawer uses `vaul`, unmaintained since
// 2024. The handle at the top is only a mark: there is no drag to close, Esc and the Cancel
// button always work.
function DrawerContent({
  className,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="drawer-content"
        className={cn(
          'fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] animate-dz-sheet flex-col gap-3.5 overflow-y-auto rounded-t-[22px] border-t border-border-strong bg-surface-2 px-[18px] pt-2.5 pb-[max(30px,env(safe-area-inset-bottom))] text-text outline-none motion-reduce:animate-dz-fade',
          className,
        )}
        {...props}
      >
        <span
          aria-hidden
          className="h-[5px] w-[38px] shrink-0 self-center rounded-[3px] bg-border-hover"
        />
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DrawerHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div data-slot="drawer-header" className={cn('grid gap-2 text-left', className)} {...props} />
  );
}

function DrawerFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="drawer-footer" className={cn('grid gap-3.5', className)} {...props} />;
}

function DrawerTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="drawer-title"
      className={cn('text-[19px] font-semibold tracking-[-0.01em]', className)}
      {...props}
    />
  );
}

function DrawerDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="drawer-description"
      className={cn('text-[14.5px] leading-[1.5] text-text-muted', className)}
      {...props}
    />
  );
}

export {
  Dialog as Drawer,
  DialogClose as DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DialogTrigger as DrawerTrigger,
};
