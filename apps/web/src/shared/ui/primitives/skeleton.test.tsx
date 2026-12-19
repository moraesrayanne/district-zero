import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { Skeleton } from './skeleton';

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);

    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('stops pulsing for who asks for less motion', () => {
    const { container } = render(<Skeleton />);

    expect(container.firstElementChild).toHaveClass('motion-reduce:animate-none');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
