import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ServerStatus } from '@dz/shared';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { PowerControls, type PowerControlsProps } from './PowerControls';

function setup(props: Partial<PowerControlsProps> = {}) {
  const handlers = { onStart: vi.fn(), onRestart: vi.fn(), onStop: vi.fn() };
  render(<PowerControls status="on" layout="bar" {...handlers} {...props} />);
  return handlers;
}

function available(name: string) {
  return screen.getByRole('button', { name }).getAttribute('aria-disabled') !== 'true';
}

describe('PowerControls (bar)', () => {
  it.each<[ServerStatus, [boolean, boolean, boolean]]>([
    ['off', [true, false, false]],
    ['failed', [true, false, false]],
    ['on', [false, true, true]],
    ['problem', [false, true, true]],
    ['starting', [false, false, false]],
    ['updating', [false, false, false]],
    ['stopping', [false, false, false]],
  ])('offers the right buttons when the server is %s', (status, [start, restart, stop]) => {
    setup({ status });

    expect(available('Ligar')).toBe(start);
    expect(available('Reiniciar')).toBe(restart);
    expect(available('Desligar')).toBe(stop);
  });

  it('calls only the handler of an available button', async () => {
    const user = userEvent.setup();
    const { onStart, onRestart, onStop } = setup({ status: 'on' });

    await user.click(screen.getByRole('button', { name: 'Ligar' }));
    await user.click(screen.getByRole('button', { name: 'Reiniciar' }));
    await user.click(screen.getByRole('button', { name: 'Desligar' }));

    expect(onStart).not.toHaveBeenCalled();
    expect(onRestart).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('keeps every button reachable by keyboard and says why they are unavailable', () => {
    setup({ status: 'on', blockedReason: 'backup' });

    const reason = screen.getByText('Backup em andamento, tente de novo em instantes.');
    for (const name of ['Ligar', 'Reiniciar', 'Desligar']) {
      const button = screen.getByRole('button', { name });
      expect(button).not.toBeDisabled();
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).toHaveAccessibleDescription(reason.textContent);
    }
  });

  it.each<[ServerStatus, 'transition' | 'offline', string]>([
    ['starting', 'transition', 'Aguarde terminar de ligar.'],
    ['stopping', 'transition', 'Desligando…'],
    ['on', 'offline', 'Sem comunicação com o servidor.'],
  ])('shows the reason line for %s (%s)', (status, blockedReason, text) => {
    setup({ status, blockedReason });

    expect(screen.getByText(text)).toBeVisible();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <PowerControls
        status="on"
        layout="bar"
        blockedReason="backup"
        onStart={vi.fn()}
        onRestart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('PowerControls (mobile)', () => {
  it.each<[ServerStatus, string]>([
    ['off', 'Ligar servidor'],
    ['failed', 'Ligar servidor'],
    ['on', 'Desligar servidor'],
    ['problem', 'Desligar servidor'],
  ])('shows one button for %s: "%s"', (status, label) => {
    setup({ status, layout: 'mobile' });

    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: label })).toBeVisible();
  });

  it('starts a server that is off and stops one that is on', async () => {
    const user = userEvent.setup();
    const off = setup({ status: 'off', layout: 'mobile' });
    await user.click(screen.getByRole('button', { name: 'Ligar servidor' }));
    expect(off.onStart).toHaveBeenCalledTimes(1);
    expect(off.onStop).not.toHaveBeenCalled();
  });

  it('stops a server that is on', async () => {
    const user = userEvent.setup();
    const { onStart, onStop } = setup({ status: 'on', layout: 'mobile' });

    await user.click(screen.getByRole('button', { name: 'Desligar servidor' }));

    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onStart).not.toHaveBeenCalled();
  });

  it.each<[ServerStatus, string]>([
    ['starting', 'Ligando…'],
    ['updating', 'Ligando…'],
    ['stopping', 'Desligando…'],
  ])('names the wait in the button while the server is %s', async (status, label) => {
    const user = userEvent.setup();
    const { onStart, onStop } = setup({ status, layout: 'mobile', blockedReason: 'transition' });

    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await user.click(button);

    expect(onStart).not.toHaveBeenCalled();
    expect(onStop).not.toHaveBeenCalled();
  });

  it('puts the reason of a backup or lost contact above the button', () => {
    setup({ status: 'on', layout: 'mobile', blockedReason: 'offline' });

    expect(screen.getByRole('button', { name: 'Desligar servidor' })).toHaveAccessibleDescription(
      'Sem comunicação com o servidor.',
    );
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <PowerControls
        status="on"
        layout="mobile"
        onStart={vi.fn()}
        onRestart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
