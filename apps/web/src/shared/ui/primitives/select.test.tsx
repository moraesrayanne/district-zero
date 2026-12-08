import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

function renderSelect(onValueChange = vi.fn()) {
  const view = render(
    <Select onValueChange={onValueChange}>
      <SelectTrigger aria-label="Dificuldade">
        <SelectValue placeholder="Escolha" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="easy">Fácil</SelectItem>
        <SelectItem value="normal">Normal</SelectItem>
        <SelectItem value="hard">Difícil</SelectItem>
      </SelectContent>
    </Select>,
  );
  return { ...view, onValueChange };
}

describe('Select', () => {
  it('is a combobox with an accessible name and the placeholder', () => {
    renderSelect();

    const trigger = screen.getByRole('combobox', { name: 'Dificuldade' });
    expect(trigger).toHaveTextContent('Escolha');
  });

  it('opens with Enter, moves with the arrows, picks with Enter and closes', async () => {
    const user = userEvent.setup();
    const { onValueChange } = renderSelect();

    await user.tab();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Fácil',
      'Normal',
      'Difícil',
    ]);

    await user.keyboard('{ArrowDown}{Enter}');

    expect(onValueChange).toHaveBeenCalledWith('normal');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Dificuldade' })).toHaveTextContent('Normal');
  });

  it('closes with Esc and keeps the focus on the trigger', async () => {
    const user = userEvent.setup();
    renderSelect();

    await user.tab();
    await user.keyboard(' ');
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveFocus();
  });

  it('has no accessibility violations, closed and open', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderSelect();
    expect(await axe(baseElement)).toHaveNoViolations();

    await user.tab();
    await user.keyboard('{Enter}');
    const listbox = await screen.findByRole('listbox');

    // Radix hides the rest of the page while the list is open, which axe flags on the whole body.
    expect(await axe(listbox)).toHaveNoViolations();
  });

  it('marks the option the game ships with as padrão', async () => {
    const user = userEvent.setup();
    render(
      <Select>
        <SelectTrigger aria-label="Dificuldade">
          <SelectValue placeholder="Escolha" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="easy">Fácil</SelectItem>
          <SelectItem value="normal" isDefault>
            Normal
          </SelectItem>
        </SelectContent>
      </Select>,
    );

    await user.click(screen.getByRole('combobox', { name: 'Dificuldade' }));

    expect(await screen.findByRole('option', { name: /Normal/ })).toHaveTextContent('padrão');
    expect(screen.getByRole('option', { name: 'Fácil' })).not.toHaveTextContent('padrão');
  });
});
