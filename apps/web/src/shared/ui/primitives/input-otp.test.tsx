import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { OtpInput } from './input-otp';

function Controlled({ onComplete }: { onComplete?: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <OtpInput
      aria-label="Código de verificação"
      value={value}
      onChange={setValue}
      onComplete={onComplete}
    />
  );
}

describe('OtpInput', () => {
  it('asks for a numeric keyboard and lets the phone suggest the code', () => {
    render(<Controlled />);

    const input = screen.getByRole('textbox', { name: 'Código de verificação' });
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('maxlength', '6');
  });

  it('accepts the whole code pasted at once', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    render(<Controlled onComplete={onComplete} />);

    await user.click(screen.getByRole('textbox'));
    await user.paste('123456');

    expect(screen.getByRole('textbox')).toHaveValue('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('refuses letters, typed or pasted', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const input = screen.getByRole('textbox');

    await user.click(input);
    await user.keyboard('abc');
    expect(input).toHaveValue('');

    await user.paste('12ab56');
    expect(input).toHaveValue('');
  });

  it('accepts digits typed one by one and erases with Backspace', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const input = screen.getByRole('textbox');

    await user.click(input);
    await user.keyboard('123');
    expect(input).toHaveValue('123');

    await user.keyboard('{Backspace}');
    expect(input).toHaveValue('12');
  });

  it('is reached with the keyboard and has no accessibility violations', async () => {
    const user = userEvent.setup();
    const { container } = render(<Controlled />);

    await user.tab();

    expect(screen.getByRole('textbox')).toHaveFocus();
    expect(await axe(container)).toHaveNoViolations();
  });
});
