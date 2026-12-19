import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { SegmentedControl } from './SegmentedControl';

const ITEMS = [
  { value: 'cpu', label: 'CPU' },
  { value: 'mem', label: 'Memória' },
  { value: 'disk', label: 'Disco' },
] as const;

type Value = (typeof ITEMS)[number]['value'];

function Harness({
  semantics,
  onChange,
}: {
  semantics?: 'tabs' | 'buttons';
  onChange?: (value: Value) => void;
}) {
  const [value, setValue] = useState<Value>('cpu');
  return (
    <SegmentedControl
      label="Métrica"
      items={ITEMS}
      value={value}
      semantics={semantics}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('SegmentedControl', () => {
  it('is a tab list with one selected tab, in the tabs semantics', () => {
    render(<Harness semantics="tabs" />);

    expect(screen.getByRole('tablist', { name: 'Métrica' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'CPU' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Memória' })).toHaveAttribute('aria-selected', 'false');
  });

  it('moves the selection and the focus with the arrow keys, wrapping around', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness semantics="tabs" onChange={onChange} />);

    screen.getByRole('tab', { name: 'CPU' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Memória' })).toHaveFocus();
    expect(onChange).toHaveBeenLastCalledWith('mem');

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Disco' })).toHaveFocus();
    expect(onChange).toHaveBeenLastCalledWith('disk');

    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'CPU' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Disco' })).toHaveFocus();
  });

  it('keeps only the selected tab in the tab order', () => {
    render(<Harness semantics="tabs" />);

    expect(screen.getByRole('tab', { name: 'CPU' })).not.toHaveAttribute('tabindex');
    expect(screen.getByRole('tab', { name: 'Memória' })).toHaveAttribute('tabindex', '-1');
  });

  it('is a group of toggle buttons by default, without arrow-key movement', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    expect(screen.getByRole('group', { name: 'Métrica' })).toBeInTheDocument();
    const cpu = screen.getByRole('button', { name: 'CPU' });
    expect(cpu).toHaveAttribute('aria-pressed', 'true');

    cpu.focus();
    await user.keyboard('{ArrowRight}');
    expect(cpu).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Disco' }));
    expect(screen.getByRole('button', { name: 'Disco' })).toHaveAttribute('aria-pressed', 'true');
    expect(cpu).toHaveAttribute('aria-pressed', 'false');
  });

  it('has no accessibility violations in either semantics', async () => {
    const { container, rerender } = render(<Harness semantics="tabs" />);
    expect(await axe(container)).toHaveNoViolations();

    rerender(<Harness semantics="buttons" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
