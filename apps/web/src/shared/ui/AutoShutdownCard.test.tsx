import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { AutoShutdownCard, type AutoShutdownCardProps } from './AutoShutdownCard';

const BASE: AutoShutdownCardProps = { enabled: true, minutes: 30, playersOnline: 0 };

describe('AutoShutdownCard (card)', () => {
  it('says it is off when disabled and locks the field', () => {
    render(<AutoShutdownCard {...BASE} enabled={false} />);

    expect(screen.getByText('Desativado')).toBeVisible();
    expect(screen.getByText('O servidor fica ligado até alguém desligar.')).toBeVisible();
    expect(screen.getByLabelText(/Desligar após/)).toBeDisabled();
  });

  it('says it is active, with the limit, while the server is not counting', () => {
    render(<AutoShutdownCard {...BASE} />);

    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).toBeChecked();
    expect(screen.getByText('Quando ligar, desliga após 30 min sem jogadores.')).toBeVisible();
  });

  it.each([
    [1, 'Pausado: 1 jogador online'],
    [2, 'Pausado: 2 jogadores online'],
  ])('pauses while %i player(s) are online', (playersOnline, title) => {
    render(<AutoShutdownCard {...BASE} playersOnline={playersOnline} />);

    expect(screen.getByText(title)).toBeVisible();
    expect(
      screen.getByText('Volta a contar quando todos saírem. Desliga após 30 min vazio.'),
    ).toBeVisible();
  });

  it('counts down with the time the count began', () => {
    render(
      <AutoShutdownCard
        {...BASE}
        remainingMin={18}
        countdownStartedAt="2026-12-05T20:23:00-03:00"
      />,
    );

    expect(screen.getByText('Desliga em 18 min se ninguém entrar')).toBeVisible();
    expect(screen.getByText('Contagem de 30 min começou às 20:23.')).toBeVisible();
  });

  it('toggles from the switch', async () => {
    const user = userEvent.setup();
    const onEnabledChange = vi.fn();
    render(<AutoShutdownCard {...BASE} onEnabledChange={onEnabledChange} />);

    await user.click(screen.getByRole('switch', { name: 'Desligamento automático' }));

    expect(onEnabledChange).toHaveBeenCalledWith(false);
  });

  it('reports a valid number of minutes', async () => {
    const user = userEvent.setup();
    const onMinutesChange = vi.fn();
    render(<AutoShutdownCard {...BASE} onMinutesChange={onMinutesChange} />);

    const field = screen.getByLabelText(/Desligar após/);
    await user.clear(field);
    await user.type(field, '45');

    expect(onMinutesChange).toHaveBeenLastCalledWith(45);
    expect(screen.queryByText(/Use um valor/)).not.toBeInTheDocument();
  });

  it.each(['4', '241', '', '12.5'])('rejects "%s" with a message, without calling back', (text) => {
    const onMinutesChange = vi.fn();
    render(<AutoShutdownCard {...BASE} onMinutesChange={onMinutesChange} />);

    const field = screen.getByLabelText(/Desligar após/);
    fireEvent.change(field, { target: { value: text } });

    expect(onMinutesChange).not.toHaveBeenCalled();
    expect(field).toBeInvalid();
    expect(screen.getByText('Use um valor entre 5 e 240 minutos.')).toBeVisible();
    expect(field).toHaveAccessibleDescription('Use um valor entre 5 e 240 minutos.');
  });

  it('shows the value from the server when it changes from outside', () => {
    const { rerender } = render(<AutoShutdownCard {...BASE} />);

    rerender(<AutoShutdownCard {...BASE} minutes={60} />);

    expect(screen.getByLabelText(/Desligar após/)).toHaveValue(60);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<AutoShutdownCard {...BASE} remainingMin={10} />);

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('AutoShutdownCard (line)', () => {
  it.each<[Partial<AutoShutdownCardProps>, string]>([
    [{ enabled: false }, 'Desligamento automático desativado'],
    [{ playersOnline: 2 }, 'Desligamento automático pausado: 2 jogadores online'],
    [{ remainingMin: 18 }, 'Desliga em 18 min se ninguém entrar'],
    [{}, 'Desligamento automático ativo: 30 min'],
  ])('summarizes in one line (%j)', (override, text) => {
    render(<AutoShutdownCard {...BASE} {...override} layout="line" />);

    expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });
});

describe('AutoShutdownCard (not active yet)', () => {
  it('says so in the card, with no time and the controls off', () => {
    render(<AutoShutdownCard {...BASE} unavailable remainingMin={18} countdownStartedAt="x" />);

    expect(screen.getByRole('heading', { name: 'Desligamento automático' })).toBeVisible();
    expect(screen.getByText('Ainda não ativo')).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).not.toBeChecked();
    expect(screen.getByLabelText(/Desligar após/)).toBeDisabled();
    expect(screen.getByLabelText(/Desligar após/)).toHaveValue(null);
    expect(screen.queryByText(/Desliga em/)).toBeNull();
  });

  it('says so in the line of the phone', () => {
    render(<AutoShutdownCard {...BASE} unavailable layout="line" />);

    expect(screen.getByText('Desligamento automático: ainda não ativo')).toBeVisible();
  });
});
