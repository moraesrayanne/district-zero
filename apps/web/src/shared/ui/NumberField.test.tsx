import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { NumberField, type NumberFieldProps } from './NumberField';

type Overrides = Partial<Omit<NumberFieldProps, 'value' | 'onChange'>> & {
  initial?: number | null;
  onChange?: (value: number | null) => void;
};

function Harness({ initial = null, onChange, ...props }: Overrides) {
  const [value, setValue] = useState<number | null>(initial);

  return (
    <>
      <label htmlFor="field">Multiplicador</label>
      <NumberField
        id="field"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        {...props}
      />
      <span data-testid="form-value">{String(value)}</span>
    </>
  );
}

function setup(overrides: Overrides = {}) {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Harness onChange={onChange} {...overrides} />);
  return { user, onChange, field: screen.getByRole('spinbutton', { name: 'Multiplicador' }) };
}

describe('NumberField', () => {
  it('passes the number to the form when 1,5 is typed', async () => {
    const { user, field, onChange } = setup({ decimals: 1 });

    await user.type(field, '1,5');

    expect(onChange).toHaveBeenLastCalledWith(1.5);
    expect(screen.getByTestId('form-value')).toHaveTextContent('1.5');
    expect(field).toHaveValue('1,5');
  });

  it('is a text input with a decimal keyboard', () => {
    const { field } = setup();

    expect(field).toHaveAttribute('type', 'text');
    expect(field).toHaveAttribute('inputmode', 'decimal');
  });

  it('formats the value on blur, with grouping when asked', async () => {
    const { user, field } = setup({ decimals: 2, grouping: true });

    await user.type(field, '1234,50');
    expect(field).toHaveValue('1234,50');
    await user.tab();

    expect(field).toHaveValue('1.234,5');
  });

  it.each([
    ['1.234,5', 1234.5],
    ['1234.5', 1234.5],
    ['-3', -3],
  ])('accepts %j pasted', async (pasted, expected) => {
    const { user, field, onChange } = setup({ decimals: 1 });

    await user.click(field);
    await user.paste(pasted);

    expect(onChange).toHaveBeenLastCalledWith(expected);
  });

  it('turns -0 into 0', async () => {
    const { user, field, onChange } = setup();

    await user.type(field, '-0');

    expect(onChange).toHaveBeenLastCalledWith(0);
    expect(Object.is(onChange.mock.lastCall?.[0], -0)).toBe(false);
  });

  it('sends null when the field is emptied', async () => {
    const { user, field, onChange } = setup({ initial: 5 });

    await user.clear(field);

    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(field).not.toHaveAttribute('aria-invalid');
  });

  it('keeps invalid text, shows the message and does not call onChange with a wrong number', async () => {
    const { user, field, onChange } = setup({ initial: 2, decimals: 1 });

    await user.clear(field);
    onChange.mockClear();
    await user.type(field, 'abc');

    expect(onChange).not.toHaveBeenCalled();
    expect(field).toHaveValue('abc');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('Digite um número, por exemplo 1,5.');

    await user.tab();
    expect(field).toHaveValue('abc');
  });

  it('refuses more decimal places than allowed', async () => {
    const { user, field, onChange } = setup({ decimals: 1 });

    await user.type(field, '1,55');

    expect(field).toHaveAccessibleDescription('Use no máximo 1 casa decimal.');
    expect(onChange).toHaveBeenLastCalledWith(1.5);
  });

  it('asks for an integer when no decimals are allowed', async () => {
    const { user, field } = setup();

    await user.type(field, '1,5');

    expect(field).toHaveAccessibleDescription('Use um número inteiro, sem casas decimais.');
  });

  it('refuses numbers beyond the safe limit of JavaScript', async () => {
    const { user, field, onChange } = setup();

    await user.type(field, '9007199254740993');

    expect(field).toHaveAccessibleDescription('Esse número é grande demais.');
    expect(onChange).not.toHaveBeenCalledWith(9007199254740992);
  });

  it('shows the range message and keeps the last valid value out of the form', async () => {
    const { user, field, onChange } = setup({ min: 0, max: 10, decimals: 1 });

    await user.type(field, '11');

    expect(field).toHaveAccessibleDescription('Use um valor entre 0 e 10.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it.each([
    [{ min: 5 }, '1', 'O valor mínimo é 5.'],
    [{ max: 5 }, '9', 'O valor máximo é 5.'],
  ])('names the one limit that exists (%j)', async (limits, typed, message) => {
    const { user, field } = setup(limits);

    await user.type(field, typed);

    expect(field).toHaveAccessibleDescription(message);
  });

  it('clears the message once the text becomes valid', async () => {
    const { user, field } = setup({ max: 10 });

    await user.type(field, '11');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await user.type(field, '{Backspace}');

    expect(field).not.toHaveAttribute('aria-invalid');
    expect(field).not.toHaveAccessibleDescription();
  });

  it('lets a lone minus sign or comma pass while the number is being written', async () => {
    const { user, field, onChange } = setup({ decimals: 1, min: -5 });

    await user.type(field, '-');
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(onChange).not.toHaveBeenCalled();

    await user.type(field, '2,');
    expect(onChange).toHaveBeenLastCalledWith(-2);
    expect(field).toHaveValue('-2,');
  });

  it('flags a lone minus sign when the person leaves the field', async () => {
    const { user, field } = setup();

    await user.type(field, '-');
    await user.tab();

    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('follows the value the form sets from outside', () => {
    const { rerender } = render(
      <NumberField aria-label="Valor" value={1.5} decimals={1} onChange={vi.fn()} />,
    );
    expect(screen.getByRole('spinbutton')).toHaveValue('1,5');

    rerender(<NumberField aria-label="Valor" value={null} decimals={1} onChange={vi.fn()} />);

    expect(screen.getByRole('spinbutton')).toHaveValue('');
  });

  it('calls the onBlur it received', async () => {
    const onBlur = vi.fn();
    const { user } = setup({ onBlur });

    await user.click(screen.getByRole('spinbutton'));
    await user.tab();

    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  describe('keyboard', () => {
    it('steps with the arrows, without rounding noise', async () => {
      const { user, field, onChange } = setup({ initial: 0.1, step: 0.1, decimals: 1 });

      field.focus();
      await user.keyboard('{ArrowUp}{ArrowUp}');
      expect(onChange).toHaveBeenLastCalledWith(0.3);
      expect(field).toHaveValue('0,3');

      await user.keyboard('{ArrowDown}');
      expect(onChange).toHaveBeenLastCalledWith(0.2);
    });

    it('moves ten steps with PageUp and PageDown', async () => {
      const { user, field, onChange } = setup({ initial: 20, step: 2 });

      field.focus();
      await user.keyboard('{PageUp}');
      expect(onChange).toHaveBeenLastCalledWith(40);

      await user.keyboard('{PageDown}{PageDown}');
      expect(onChange).toHaveBeenLastCalledWith(0);
    });

    it('stops at the limits and jumps to them with Home and End', async () => {
      const { user, field, onChange } = setup({ initial: 9, min: 0, max: 10 });

      field.focus();
      await user.keyboard('{ArrowUp}{ArrowUp}');
      expect(onChange).toHaveBeenLastCalledWith(10);
      await user.keyboard('{Home}');
      expect(onChange).toHaveBeenLastCalledWith(0);
      await user.keyboard('{ArrowDown}');
      expect(onChange).toHaveBeenLastCalledWith(0);
      await user.keyboard('{End}');
      expect(onChange).toHaveBeenLastCalledWith(10);
    });

    it('starts from zero when the field is empty and replaces invalid text', async () => {
      const { user, field, onChange } = setup({ decimals: 1 });

      await user.type(field, 'abc');
      await user.keyboard('{ArrowUp}');

      expect(onChange).toHaveBeenLastCalledWith(1);
      expect(field).toHaveValue('1');
      expect(field).not.toHaveAttribute('aria-invalid');
    });

    it('does nothing when disabled or read-only', async () => {
      const { onChange } = setup({ initial: 3, readOnly: true });
      screen.getByRole('spinbutton').focus();
      await userEvent.keyboard('{ArrowUp}');

      expect(onChange).not.toHaveBeenCalled();
    });

    it('lets the consumer handler cancel a key', async () => {
      const { user, field, onChange } = setup({
        initial: 3,
        onKeyDown: (event) => event.preventDefault(),
      });

      field.focus();
      await user.keyboard('{ArrowUp}');

      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('screen reader values', () => {
    it('exposes the spinbutton role with the limits and the current value', () => {
      const { field } = setup({ initial: 1.5, min: 0, max: 10, decimals: 1 });

      expect(field).toHaveAttribute('role', 'spinbutton');
      expect(field).toHaveAttribute('aria-valuemin', '0');
      expect(field).toHaveAttribute('aria-valuemax', '10');
      expect(field).toHaveAttribute('aria-valuenow', '1.5');
      expect(field).toHaveAttribute('aria-valuetext', '1,5');
    });

    it('updates the values as the arrows move the number', async () => {
      const { user, field } = setup({ initial: 1, step: 0.5, decimals: 1 });

      field.focus();
      await user.keyboard('{ArrowUp}');

      expect(field).toHaveAttribute('aria-valuenow', '1.5');
      expect(field).toHaveAttribute('aria-valuetext', '1,5');
    });

    it('leaves out the current value while the text is invalid or empty', async () => {
      const { user, field } = setup({ initial: 4, max: 10 });

      await user.type(field, '9');
      expect(field).toHaveValue('49');
      expect(field).not.toHaveAttribute('aria-valuenow');
      await user.type(field, '{Backspace}');
      expect(field).toHaveAttribute('aria-valuenow', '4');
      await user.clear(field);
      expect(field).not.toHaveAttribute('aria-valuenow');
    });

    it('announces the message politely and links it to the field', async () => {
      const { user, field } = setup({ max: 10 });

      await user.type(field, '11');

      expect(screen.getByRole('status')).toHaveTextContent('O valor máximo é 10.');
      expect(field).toHaveAccessibleDescription('O valor máximo é 10.');
    });

    it('keeps the consumer description next to the message', () => {
      render(
        <>
          <p id="dica">Entre 0 e 10.</p>
          <NumberField
            aria-label="Valor"
            aria-describedby="dica"
            value={1}
            max={0}
            onChange={vi.fn()}
          />
        </>,
      );

      expect(screen.getByRole('spinbutton')).toHaveAccessibleDescription('Entre 0 e 10.');
    });
  });

  it('has no accessibility violations, valid or invalid', async () => {
    const { user, field } = setup({ initial: 2, max: 10, min: 0 });
    const { baseElement } = { baseElement: document.body };

    expect(await axe(baseElement)).toHaveNoViolations();

    await user.type(field, '9');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(await axe(baseElement)).toHaveNoViolations();
  });

  describe('unit, stepper and external error', () => {
    it('shows the unit after the number and describes the field with it', () => {
      const { field } = setup({ initial: 3, unit: 'zumbis' });

      expect(screen.getByText('zumbis')).toBeVisible();
      expect(field).toHaveAccessibleDescription('zumbis');
    });

    it('steps with the buttons of the stepper, which are out of the tab order', async () => {
      const { user, field } = setup({ initial: 3, decimals: 0, max: 4 });
      const up = screen.getByText('▲');
      const down = screen.getByText('▼');

      expect(up).toHaveAttribute('tabindex', '-1');

      await user.click(up);
      expect(field).toHaveValue('4');

      await user.click(up);
      expect(field).toHaveValue('4');

      await user.click(down);
      expect(field).toHaveValue('3');
    });

    it('has no stepper with decimals, unless asked', () => {
      const { unmount } = render(<Harness initial={1.5} decimals={1} />);
      expect(screen.queryByText('▲')).not.toBeInTheDocument();
      unmount();

      render(<Harness initial={1.5} decimals={1} stepper />);
      expect(screen.getByText('▲')).toBeInTheDocument();
    });

    it('shows the error the form found, and flags the field', () => {
      const { field } = setup({ initial: 3, error: 'O servidor recusou este valor.' });

      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAccessibleDescription('O servidor recusou este valor.');
    });
  });
});
