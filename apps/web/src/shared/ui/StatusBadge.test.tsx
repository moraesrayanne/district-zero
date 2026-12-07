import { STATE_TONES } from '@dz/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { StatusBadge } from './StatusBadge';

describe('StatusBadge', () => {
  it.each(STATE_TONES)('shows the label as visible text and an icon in the %s tone', (tone) => {
    const { container } = render(<StatusBadge tone={tone} label="Ligado" />);

    expect(screen.getByText('Ligado')).toBeVisible();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('reads as its label only, since the icon is decoration', () => {
    const { container } = render(<StatusBadge tone="busy" label="Ligando" />);

    expect(container).toHaveTextContent(/^Ligando$/);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('has no accessibility violations in any tone', async () => {
    const { container } = render(
      <div>
        {STATE_TONES.map((tone) => (
          <StatusBadge key={tone} tone={tone} label={`Estado ${tone}`} />
        ))}
      </div>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
