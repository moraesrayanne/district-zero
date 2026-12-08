import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { HistoryChart } from './HistoryChart';

const SERIES = Array.from({ length: 21 }, (_, index) => 20 + index);

describe('HistoryChart', () => {
  it('describes the metric to a screen reader and lists it in the legend', () => {
    render(<HistoryChart metric="cpu" range="1h" series={SERIES} gaps={[]} />);

    expect(screen.getByRole('img', { name: 'Histórico de CPU' })).toBeInTheDocument();
    expect(screen.getByText('CPU')).toBeVisible();
    expect(screen.getByText('Servidor desligado (sem dados, normal)')).toBeVisible();
  });

  it.each([
    ['1h', ['−60 min', 'agora']],
    ['24h', ['06:00', 'agora']],
    ['7d', ['sáb', 'sex']],
  ] as const)('labels the time axis for %s', (range, labels) => {
    const { container } = render(
      <HistoryChart metric="mem" range={range} series={SERIES} gaps={[]} />,
    );

    const text = [...container.querySelectorAll('text')].map((node) => node.textContent);
    expect(text).toEqual(expect.arrayContaining([...labels, '100', '50', '0']));
  });

  it('draws one line when there is no gap', () => {
    const { container } = render(
      <HistoryChart metric="cpu" range="1h" series={SERIES} gaps={[]} />,
    );

    expect(container.querySelectorAll('path[stroke]')).toHaveLength(1);
    expect(container.querySelectorAll('rect')).toHaveLength(0);
  });

  it('breaks the line at a gap, shows a labeled band and mentions it to the screen reader', () => {
    const { container } = render(
      <HistoryChart
        metric="cpu"
        range="24h"
        series={SERIES}
        gaps={[{ from: 0.4, to: 0.6, label: 'Servidor desligado' }]}
      />,
    );

    expect(container.querySelectorAll('path[stroke]')).toHaveLength(2);
    expect(container.querySelectorAll('rect')).toHaveLength(1);
    expect(screen.getByText('Servidor desligado')).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: 'Histórico de CPU, com períodos em que o servidor estava desligado',
      }),
    ).toBeInTheDocument();
  });

  it('leaves the label out of a band too narrow to hold it', () => {
    render(
      <HistoryChart
        metric="cpu"
        range="1h"
        series={SERIES}
        gaps={[{ from: 0.5, to: 0.52, label: 'Servidor desligado' }]}
      />,
    );

    expect(screen.queryByText('Servidor desligado')).not.toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <HistoryChart
        metric="net"
        range="7d"
        series={SERIES}
        gaps={[{ from: 0.1, to: 0.3, label: 'Servidor desligado' }]}
      />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
