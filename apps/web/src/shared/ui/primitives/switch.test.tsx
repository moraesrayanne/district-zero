import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { Switch } from './switch';

describe('Switch', () => {
  it('has the switch role, the label as name and the checked state', () => {
    render(
      <>
        <Switch id="mods" defaultChecked />
        <label htmlFor="mods">Mods</label>
      </>,
    );

    expect(screen.getByRole('switch', { name: 'Mods' })).toBeChecked();
  });

  it('toggles with Space and with the mouse', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Mods" onCheckedChange={onCheckedChange} />);
    const toggle = screen.getByRole('switch', { name: 'Mods' });

    await user.tab();
    await user.keyboard(' ');
    expect(toggle).toBeChecked();

    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(onCheckedChange).toHaveBeenNthCalledWith(1, true);
    expect(onCheckedChange).toHaveBeenNthCalledWith(2, false);
  });

  it('does not toggle when disabled', async () => {
    const user = userEvent.setup();
    render(<Switch aria-label="Mods" disabled />);

    await user.click(screen.getByRole('switch'));

    expect(screen.getByRole('switch')).not.toBeChecked();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <>
        <Switch aria-label="Ligado" defaultChecked />
        <Switch aria-label="Desligado" />
        <Switch aria-label="Desabilitado" disabled />
      </>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows Sim or Não beside the knob, and leaves it out when asked', () => {
    const { rerender } = render(<Switch aria-label="Mods" />);
    expect(screen.getByText('Não')).toBeInTheDocument();
    expect(screen.getByText('Sim')).toBeInTheDocument();

    rerender(<Switch aria-label="Mods" labels={{ on: 'Ligado', off: 'Desligado' }} />);
    expect(screen.getByText('Ligado')).toBeInTheDocument();

    rerender(<Switch aria-label="Mods" labels={null} />);
    expect(screen.queryByText('Sim')).not.toBeInTheDocument();
    expect(screen.queryByText('Ligado')).not.toBeInTheDocument();
  });
});
