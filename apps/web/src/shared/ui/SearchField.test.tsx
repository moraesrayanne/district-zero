import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { SearchField } from './SearchField';

describe('SearchField', () => {
  it('is a search box named by its aria-label', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SearchField aria-label="Buscar opções" placeholder="Buscar" onChange={onChange} />);

    await user.type(screen.getByRole('searchbox', { name: 'Buscar opções' }), 'ab');

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(screen.getByPlaceholderText('Buscar')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<SearchField aria-label="Buscar opções" />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
