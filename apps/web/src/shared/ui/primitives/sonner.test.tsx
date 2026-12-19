import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { toast, Toaster } from './sonner';

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
});

describe('Toast', () => {
  it('announces a success politely, in the "Notificações" region', async () => {
    render(<Toaster />);

    act(() => {
      toast.success('Configuração salva.');
    });

    const region = screen.getByRole('region', { name: /Notificações/ });
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(await screen.findByText('Configuração salva.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces an error assertively', async () => {
    render(<Toaster />);

    act(() => {
      toast.error('Não foi possível ligar o servidor.');
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível ligar o servidor.',
    );
  });

  it('can be dismissed', async () => {
    render(<Toaster />);

    act(() => {
      toast.info('Backup em andamento.');
    });
    await screen.findByText('Backup em andamento.');
    act(() => {
      toast.dismiss();
    });

    await waitFor(() => {
      expect(screen.queryByText('Backup em andamento.')).not.toBeInTheDocument();
    });
  });

  it('has no accessibility violations with toasts on screen', async () => {
    const { container } = render(<Toaster />);

    act(() => {
      toast.success('Configuração salva.');
      toast.error('Falhou.');
    });
    await screen.findByText('Configuração salva.');

    expect(await axe(container)).toHaveNoViolations();
  });
});
