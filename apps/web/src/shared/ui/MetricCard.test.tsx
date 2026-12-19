import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { MetricCard } from './MetricCard';
import { sparklinePath } from './metrics';

describe('MetricCard', () => {
  it('shows the label, the value, the unit, the caption and a sparkline', () => {
    const { container } = render(
      <MetricCard label="Memória" value="5,2" unit=" / 8 GB" caption="65%" sparkline={[40, 60]} />,
    );

    expect(screen.getByText('Memória')).toBeVisible();
    expect(screen.getByText('65%')).toBeVisible();
    expect(screen.getByText(/5,2/)).toBeVisible();
    expect(screen.getByText('/ 8 GB')).toBeVisible();
    expect(container.querySelector('svg path')).toBeInTheDocument();
  });

  it('says the server is off instead of drawing a line when idle', () => {
    const { container } = render(<MetricCard label="CPU" value="—" idle sparkline={[10, 20]} />);

    expect(screen.getByText('Servidor desligado')).toBeVisible();
    expect(container.querySelector('svg')).not.toBeInTheDocument();
  });

  it('uses the short idle text on the phone card', () => {
    render(<MetricCard label="CPU" value="—" idle size="sm" />);

    expect(screen.getByText('desligado')).toBeVisible();
  });

  it('shows a skeleton, without the value, while loading', () => {
    render(<MetricCard label="CPU" value="38%" loading />);

    expect(screen.queryByText('38%')).not.toBeInTheDocument();
    expect(screen.queryByText('CPU')).not.toBeInTheDocument();
  });

  it('is a plain box unless it can be selected', () => {
    render(<MetricCard label="CPU" value="38%" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('becomes a toggle button that picks the metric of the chart', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { rerender } = render(
      <MetricCard label="CPU" value="38%" selected={false} onSelect={onSelect} />,
    );

    const button = screen.getByRole('button', { name: /CPU/ });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.click(button);
    expect(onSelect).toHaveBeenCalledTimes(1);

    rerender(<MetricCard label="CPU" value="38%" selected onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: /CPU/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <MetricCard
        label="CPU"
        value="38%"
        caption="4 núcleos"
        sparkline={[1, 2, 3]}
        onSelect={vi.fn()}
      />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('sparklinePath', () => {
  it('spreads the points over the width, 0 at the bottom', () => {
    expect(sparklinePath([0, 100], 28)).toBe('M0 28 L120 0');
  });

  it('returns nothing without values and a flat start for one value', () => {
    expect(sparklinePath([], 28)).toBe('');
    expect(sparklinePath([50], 28)).toBe('M0 14');
  });
});
