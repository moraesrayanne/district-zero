import { SERVER_STATUSES } from '@dz/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { StatusBadge } from './StatusBadge';
import { STATUS_LABELS } from './status-labels';

describe('StatusBadge', () => {
  it.each(SERVER_STATUSES)('shows the label as visible text and a mark for %s', (status) => {
    const { container } = render(<StatusBadge status={status} />);

    expect(screen.getByText(STATUS_LABELS[status])).toBeVisible();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('reads as its label only, since the mark is decoration', () => {
    const { container } = render(<StatusBadge status="starting" />);

    expect(container).toHaveTextContent(/^Ligando$/);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws a different shape for each status, so color is never the only cue', () => {
    const shapes = SERVER_STATUSES.map((status) => {
      const { container, unmount } = render(<StatusBadge status={status} />);
      const markup = container.querySelector('svg')?.innerHTML;
      unmount();
      return markup;
    });

    expect(new Set(shapes).size).toBeGreaterThanOrEqual(5);
  });

  it('draws the lost connection solid in the Painel and dashed in the catalog', () => {
    const { rerender } = render(<StatusBadge status="offline" />);
    expect(screen.getByText('Sem comunicação')).not.toHaveClass('border-dashed');

    rerender(<StatusBadge status="offline" size="lg" />);
    expect(screen.getByText('Sem comunicação')).not.toHaveClass('border-dashed');

    rerender(<StatusBadge status="offline" size="sm" />);
    expect(screen.getByText('Sem comunicação')).toHaveClass('border-dashed');
  });

  it('grows the mark with the size', () => {
    const { container, rerender } = render(<StatusBadge status="on" size="sm" />);
    expect(container.querySelector('svg')).toHaveAttribute('width', '10');

    rerender(<StatusBadge status="on" size="lg" />);
    expect(container.querySelector('svg')).toHaveAttribute('width', '12');
  });

  it('has no accessibility violations in any status', async () => {
    const { container } = render(
      <div>
        {SERVER_STATUSES.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </div>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
