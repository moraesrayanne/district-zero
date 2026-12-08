import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { ListField } from './ListField';

function Harness({ initial = ['damnlib'] }: { initial?: string[] }) {
  const [values, setValues] = useState(initial);
  return <ListField label="Mod IDs" values={values} onChange={setValues} />;
}

describe('ListField', () => {
  it('shows each value as a chip with a button to remove it', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['one', 'two']} />);

    expect(screen.getByLabelText('Mod IDs')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remover one' }));

    expect(screen.queryByText('one')).not.toBeInTheDocument();
    expect(screen.getByText('two')).toBeInTheDocument();
  });

  it('adds what is typed with Enter or the separator, without repeating a value', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = screen.getByLabelText('Mod IDs');

    await user.type(field, 'extra{Enter}');
    await user.type(field, 'second,damnlib,');

    expect(
      screen.getAllByRole('button').map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Remover damnlib', 'Remover extra', 'Remover second']);
  });

  it('removes the last value with Backspace on an empty box', async () => {
    const user = userEvent.setup();
    render(<Harness initial={['one', 'two']} />);

    await user.click(screen.getByLabelText('Mod IDs'));
    await user.keyboard('{Backspace}');

    expect(screen.queryByText('two')).not.toBeInTheDocument();
    expect(screen.getByText('one')).toBeInTheDocument();
  });

  it('keeps what was typed when the field loses the focus', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('Mod IDs'), 'kept');
    await user.tab();

    expect(screen.getByText('kept')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<Harness />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
