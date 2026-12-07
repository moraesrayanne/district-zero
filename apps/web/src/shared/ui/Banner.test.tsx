import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';

import { Banner } from './Banner';
import { BANNER_SEVERITIES } from './banner-severity';

describe('Banner', () => {
  it.each(BANNER_SEVERITIES)(
    'shows an icon, the title and the text in the %s severity',
    (severity) => {
      const { container } = render(
        <Banner severity={severity} title="Falha do backup">
          O backup das 03:00 não terminou.
        </Banner>,
      );

      expect(screen.getByText('Falha do backup')).toBeVisible();
      expect(screen.getByText('O backup das 03:00 não terminou.')).toBeVisible();
      expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    },
  );

  it('names the severity for a screen reader, since the icon is hidden', () => {
    render(<Banner severity="warning" title="Pendências não aplicadas" />);

    expect(screen.getByRole('status')).toHaveTextContent('Aviso: Pendências não aplicadas');
  });

  it('announces an error with role alert', () => {
    render(<Banner severity="error" title="Falha do backup" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Erro: Falha do backup');
  });

  it('does not interrupt for an error that was already there', () => {
    render(<Banner severity="error" title="Falha do backup" announce={false} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it.each(['info', 'warning'] as const)('uses role status for %s', (severity) => {
    render(<Banner severity={severity} title="Aviso" />);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders the action and the dismiss button only when given', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    const { rerender } = render(<Banner severity="info" title="Nova versão do jogo" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    rerender(
      <Banner
        severity="info"
        title="Nova versão do jogo"
        action={<a href="#detalhes">Ver detalhes</a>}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByRole('link', { name: 'Ver detalhes' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dispensar aviso' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <div>
        {BANNER_SEVERITIES.map((severity) => (
          <Banner
            key={severity}
            severity={severity}
            title="Título"
            action={<a href="#detalhes">Ver detalhes</a>}
            onDismiss={() => undefined}
          >
            Texto de apoio.
          </Banner>
        ))}
      </div>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
