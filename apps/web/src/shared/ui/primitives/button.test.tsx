import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { Button } from './button';

describe('Button', () => {
  it('has the button role, the given name and type "button" by default', () => {
    render(<Button>Salvar</Button>);

    expect(screen.getByRole('button', { name: 'Salvar' })).toHaveAttribute('type', 'button');
  });

  it('is activated with the keyboard (Enter and Space)', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Salvar</Button>);

    await user.tab();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('has no accessibility violations in any variant', async () => {
    const { container } = render(
      <>
        <Button variant="primary">Primário</Button>
        <Button variant="secondary">Secundário</Button>
        <Button variant="danger">Perigoso</Button>
        <Button variant="ghost">Fantasma</Button>
        <Button size="sm">Pequeno</Button>
        <Button size="lg">Grande</Button>
        <Button disabled>Desabilitado</Button>
        <Button disabledReason="Desligue o servidor antes.">Indisponível</Button>
      </>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Button with disabledReason', () => {
  function setup() {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button onClick={onClick} disabledReason="Desligue o servidor antes.">
        Reiniciar
      </Button>,
    );
    return { onClick, user, button: screen.getByRole('button', { name: 'Reiniciar' }) };
  }

  it('stays focusable with the keyboard and is marked aria-disabled, not disabled', async () => {
    const { user, button } = setup();

    await user.tab();

    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
  });

  it('shows the reason in a tooltip when it gets the focus', async () => {
    const { user } = setup();

    await user.tab();

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Desligue o servidor antes.');
  });

  it('shows the reason when hovered', async () => {
    const { user, button } = setup();

    await user.hover(button);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Desligue o servidor antes.');
  });

  it('does not fire the click by mouse or keyboard', async () => {
    const { user, button, onClick } = setup();

    await user.click(button);
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(onClick).not.toHaveBeenCalled();
  });

  it('does not submit a form', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" disabledReason="Preencha o nome.">
          Enviar
        </Button>
      </form>,
    );

    await user.click(screen.getByRole('button', { name: 'Enviar' }));

    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('Button loading and icon', () => {
  it('shows the icon before the label', () => {
    render(<Button iconStart={<svg data-testid="icon" />}>Ligar</Button>);

    const button = screen.getByRole('button', { name: 'Ligar' });
    expect(button.firstElementChild).toBe(screen.getByTestId('icon'));
  });

  it('keeps the label, shows a spinner and ignores clicks while loading', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Salvar
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Salvar' });

    await user.click(button);

    expect(onClick).not.toHaveBeenCalled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button.querySelector('[aria-hidden]')).toHaveClass('animate-dz-spin');
  });
});
