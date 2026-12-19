import { AUTO_SHUTDOWN_SUSPEND_REASONS } from '@dz/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { AUTO_SHUTDOWN_REASON_TEXT } from './auto-shutdown-reasons';
import { AutoShutdownCard, type AutoShutdownCardProps } from './AutoShutdownCard';

const BASE: AutoShutdownCardProps = { enabled: true, minutes: 30, playersOnline: 0 };

describe('AutoShutdownCard (read only)', () => {
  it('gives only the state and the countdown, with no switch and no field', () => {
    render(
      <AutoShutdownCard
        {...BASE}
        readOnly
        remainingMin={12}
        countdownStartedAt="2026-12-08T18:30:00.000Z"
      />,
    );

    expect(screen.getByText('Desliga em 12 min se ninguém entrar')).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Desligar após/)).not.toBeInTheDocument();
  });

  it('has no controls when the situation could not be read either', () => {
    render(<AutoShutdownCard {...BASE} readOnly unavailable />);

    expect(screen.getByText('Sem informação')).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Desligar após/)).not.toBeInTheDocument();
  });
});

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

  it.each(['9', '241', '', '12.5', '33'])(
    'rejects "%s" with a message, without calling back',
    (text) => {
      const onMinutesChange = vi.fn();
      render(<AutoShutdownCard {...BASE} onMinutesChange={onMinutesChange} />);

      const field = screen.getByLabelText(/Desligar após/);
      fireEvent.change(field, { target: { value: text } });

      expect(onMinutesChange).not.toHaveBeenCalled();
      expect(field).toBeInvalid();
      expect(screen.getByText('Use um valor entre 10 e 240 minutos, de 5 em 5.')).toBeVisible();
      expect(field).toHaveAccessibleDescription('Use um valor entre 10 e 240 minutos, de 5 em 5.');
    },
  );

  it('shows the refusal of the server in the field, tied to it', () => {
    render(<AutoShutdownCard {...BASE} minutesError="O servidor recusou o valor." />);

    const field = screen.getByLabelText(/Desligar após/);
    expect(screen.getByText('O servidor recusou o valor.')).toBeVisible();
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription('O servidor recusou o valor.');
  });

  it('announces the title as a polite status, so the countdown is read once a minute', () => {
    render(<AutoShutdownCard {...BASE} remainingMin={12} />);

    expect(screen.getByRole('status')).toHaveTextContent('Desliga em 12 min se ninguém entrar');
  });

  it('shows the value from the server when it changes from outside', () => {
    const { rerender } = render(<AutoShutdownCard {...BASE} />);

    rerender(<AutoShutdownCard {...BASE} minutes={60} />);

    expect(screen.getByLabelText(/Desligar após/)).toHaveValue(60);
  });

  it.each<[string, Partial<AutoShutdownCardProps>]>([
    ['off', { enabled: false }],
    ['idle', {}],
    ['paused', { playersOnline: 2 }],
    ['counting', { remainingMin: 10, countdownStartedAt: '2026-12-05T20:23:00-03:00' }],
    ['with the refusal of the server', { minutesError: 'Valor recusado.' }],
  ])('has no accessibility violations (%s)', async (_name, override) => {
    const { container } = render(<AutoShutdownCard {...BASE} {...override} />);

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('AutoShutdownCard (em espera)', () => {
  it.each(AUTO_SHUTDOWN_SUSPEND_REASONS)('says why it waits: %s', (reason) => {
    render(<AutoShutdownCard {...BASE} suspendedReason={reason} remainingMin={9} />);

    expect(screen.getByText('Em espera')).toBeVisible();
    expect(screen.getByText(AUTO_SHUTDOWN_REASON_TEXT[reason].sub)).toBeVisible();
    // A doubt never shows a countdown.
    expect(screen.queryByText(/Desliga em/)).toBeNull();
    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).toBeChecked();
  });

  it('is off when the function is off, whatever the reason', () => {
    render(<AutoShutdownCard {...BASE} enabled={false} suspendedReason="backup_window" />);

    expect(screen.getByText('Desativado')).toBeVisible();
    expect(screen.queryByText('Em espera')).toBeNull();
  });

  it.each(AUTO_SHUTDOWN_SUSPEND_REASONS)('has no accessibility violations (%s)', async (reason) => {
    const { container } = render(<AutoShutdownCard {...BASE} suspendedReason={reason} />);

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('AutoShutdownCard (line)', () => {
  it.each<[Partial<AutoShutdownCardProps>, string]>([
    [{ enabled: false }, 'Desligamento automático desativado'],
    [{ playersOnline: 2 }, 'Desligamento automático pausado: 2 jogadores online'],
    [{ remainingMin: 18 }, 'Desliga em 18 min se ninguém entrar'],
    [{ suspendedReason: 'backup_window' }, 'Desligamento automático em espera: janela do backup'],
    [
      { suspendedReason: 'players_unknown' },
      'Desligamento automático em espera: sem confirmar os jogadores',
    ],
    [{}, 'Desligamento automático ativo: 30 min'],
  ])('summarizes in one line (%j)', (override, text) => {
    render(<AutoShutdownCard {...BASE} {...override} layout="line" />);

    expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });
});

describe('AutoShutdownCard (no information)', () => {
  it('says so in the card, with no time and the controls off', () => {
    render(<AutoShutdownCard {...BASE} unavailable remainingMin={18} countdownStartedAt="x" />);

    expect(screen.getByRole('heading', { name: 'Desligamento automático' })).toBeVisible();
    expect(screen.getByText('Sem informação')).toBeVisible();
    expect(screen.queryByText('Ainda não ativo')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Desligamento automático' })).not.toBeChecked();
    expect(screen.getByLabelText(/Desligar após/)).toBeDisabled();
    expect(screen.getByLabelText(/Desligar após/)).toHaveValue(null);
    expect(screen.queryByText(/Desliga em/)).toBeNull();
  });

  it('says so in the line of the phone', () => {
    render(<AutoShutdownCard {...BASE} unavailable layout="line" />);

    expect(screen.getByText('Desligamento automático: sem informação')).toBeVisible();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<AutoShutdownCard {...BASE} unavailable />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
