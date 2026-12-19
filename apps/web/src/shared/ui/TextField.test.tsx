import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { TextField } from './TextField';

describe('TextField', () => {
  it('ties the label to the field', () => {
    render(<TextField label="Usuário" />);

    expect(screen.getByLabelText('Usuário')).toBeInTheDocument();
  });

  it('shows the error with an icon, marks the field and describes it by the message', () => {
    render(<TextField label="Usuário" error="Digite o usuário." />);

    const field = screen.getByLabelText('Usuário');
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription('Digite o usuário.');
  });

  it('is not invalid without an error', () => {
    render(<TextField label="Usuário" />);

    expect(screen.getByLabelText('Usuário')).toBeValid();
  });

  it('lets the caller mark the field invalid when the message is somewhere else', () => {
    render(<TextField label="Senha" aria-invalid />);

    expect(screen.getByLabelText('Senha')).toBeInvalid();
  });

  it('passes the type, the autocomplete hint and the ref to the input', () => {
    let element: HTMLInputElement | null = null;
    render(
      <TextField
        label="Senha"
        type="password"
        autoComplete="current-password"
        ref={(node) => {
          element = node;
        }}
      />,
    );

    const field = screen.getByLabelText('Senha');
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'current-password');
    expect(element).toBe(field);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<TextField label="Usuário" error="Digite o usuário." />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
