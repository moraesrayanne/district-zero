import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { Pagination } from './Pagination';

describe('Pagination', () => {
  it('says which items are on the page, out of how many', () => {
    render(<Pagination page={2} perPage={12} total={4218} onPageChange={vi.fn()} />);

    expect(screen.getByText('Mostrando 13–24 de 4.218')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Página 2' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('button', { name: 'Página 352' })).toBeInTheDocument();
  });

  it('goes to a page, the next and the previous', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Pagination page={2} perPage={12} total={4218} onPageChange={onPageChange} />);

    await user.click(screen.getByRole('button', { name: 'Página 3' }));
    await user.click(screen.getByRole('button', { name: 'Próxima página' }));
    await user.click(screen.getByRole('button', { name: 'Página anterior' }));

    expect(onPageChange.mock.calls).toEqual([[3], [3], [1]]);
  });

  it('does not leave the first or the last page', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const { rerender } = render(
      <Pagination page={1} perPage={12} total={30} onPageChange={onPageChange} />,
    );

    await user.click(screen.getByRole('button', { name: 'Página anterior' }));
    expect(screen.getByRole('button', { name: 'Página anterior' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    rerender(<Pagination page={3} perPage={12} total={30} onPageChange={onPageChange} />);
    await user.click(screen.getByRole('button', { name: 'Próxima página' }));

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('shows no range when there is nothing to list', () => {
    render(<Pagination page={1} perPage={12} total={0} onPageChange={vi.fn()} />);

    expect(screen.getByText('Mostrando 0–0 de 0')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <Pagination page={1} perPage={12} total={4218} onPageChange={vi.fn()} />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
