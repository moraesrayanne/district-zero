import { START_STEPS } from '@dz/shared';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { ServerStepper } from './ServerStepper';
import { formatStepDuration } from './stepper';

describe('ServerStepper', () => {
  it('lists the four steps in order and marks the current one', () => {
    render(<ServerStepper current="update" tone="updating" />);

    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Iniciando'),
      expect.stringContaining('Atualizando'),
      expect.stringContaining('Carregando o mundo'),
      expect.stringContaining('Pronto'),
    ]);
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([
      null,
      'step',
      null,
      null,
    ]);
  });

  it.each(START_STEPS)('says the state of every step in words when the step is %s', (current) => {
    render(<ServerStepper current={current} tone="transition" />);

    const index = START_STEPS.indexOf(current);
    START_STEPS.forEach((_, position) => {
      const item = screen.getAllByRole('listitem')[position];
      if (!item) throw new Error('missing step');
      const text =
        position < index ? 'concluída' : position === index ? 'em andamento' : 'pendente';
      expect(item).toHaveTextContent(`Etapa ${text}`);
    });
  });

  it('shows how long the finished steps took, never a percent', () => {
    render(
      <ServerStepper
        current="loadWorld"
        tone="transition"
        durations={{ init: 12_000, update: 64_000 }}
      />,
    );

    const [init, update, loadWorld] = screen.getAllByRole('listitem');
    expect(init).toHaveTextContent('12 s');
    expect(update).toHaveTextContent('1 min 04 s');
    expect(loadWorld).not.toHaveTextContent(/\d/);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it('shows "ok" instead of the time in the vertical layout', () => {
    render(
      <ServerStepper
        current="loadWorld"
        tone="transition"
        orientation="vertical"
        durations={{ init: 12_000 }}
      />,
    );

    const [init, , loadWorld] = screen.getAllByRole('listitem');
    expect(within(init!).getByText('ok')).toBeVisible();
    expect(within(loadWorld!).getByText('agora')).toBeVisible();
    expect(screen.queryByText('12 s')).not.toBeInTheDocument();
  });

  it('has no accessibility violations in either layout', async () => {
    const { container, rerender } = render(<ServerStepper current="init" tone="updating" />);
    expect(await axe(container)).toHaveNoViolations();

    rerender(<ServerStepper current="ready" tone="transition" orientation="vertical" />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('formatStepDuration', () => {
  it.each([
    [0, '0 s'],
    [12_400, '12 s'],
    [59_400, '59 s'],
    [64_000, '1 min 04 s'],
    [125_000, '2 min 05 s'],
  ])('writes %i ms as "%s"', (ms, text) => {
    expect(formatStepDuration(ms)).toBe(text);
  });
});
