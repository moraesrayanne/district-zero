import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { Button } from './button';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from './drawer';

function renderDrawer() {
  return render(
    <Drawer>
      <DrawerTrigger asChild>
        <Button>Abrir</Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Reiniciar o servidor?</DrawerTitle>
          <DrawerDescription>Quem está jogando será desconectado.</DrawerDescription>
        </DrawerHeader>
        <DrawerFooter>
          <Button>Reiniciar</Button>
          <DrawerClose asChild>
            <Button variant="secondary">Cancelar</Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>,
  );
}

describe('Drawer', () => {
  it('opens as a modal dialog anchored to the bottom', async () => {
    const user = userEvent.setup();
    renderDrawer();

    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    const dialog = await screen.findByRole('dialog', { name: 'Reiniciar o servidor?' });
    expect(dialog).toHaveClass('bottom-0');
    expect(dialog).toHaveAccessibleDescription('Quem está jogando será desconectado.');
  });

  it('traps the focus, closes with Esc and gives the focus back to the trigger', async () => {
    const user = userEvent.setup();
    renderDrawer();
    const trigger = screen.getByRole('button', { name: 'Abrir' });

    await user.click(trigger);
    const dialog = await screen.findByRole('dialog');
    for (let press = 0; press < 5; press++) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('has no corner close button, and no accessibility violations', async () => {
    const user = userEvent.setup();
    renderDrawer();
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = await screen.findByRole('dialog');

    expect(screen.queryByRole('button', { name: 'Fechar' })).not.toBeInTheDocument();
    // Radix hides the rest of the page from assistive technology while a modal is open (and leaves
    // focus guards behind), which axe flags when the whole body is scanned: scan the modal itself.
    expect(await axe(dialog)).toHaveNoViolations();
  });
});
