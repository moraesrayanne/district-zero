import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { Banner, type BannerTone } from './Banner';

const TONES: BannerTone[] = ['danger', 'pending', 'neutral', 'conflict'];

describe('Banner', () => {
  it.each(TONES)('shows an icon, the title and the description in the %s tone', (tone) => {
    const { container } = render(
      <Banner tone={tone} title="Falha do backup" description="O backup das 03:00 não terminou." />,
    );

    expect(screen.getByText('Falha do backup')).toBeVisible();
    expect(screen.getByText('O backup das 03:00 não terminou.')).toBeVisible();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('announces only the danger tone at once', () => {
    const { rerender } = render(<Banner tone="danger" title="Falha do backup" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Falha do backup');

    for (const tone of TONES.filter((item) => item !== 'danger')) {
      rerender(<Banner tone={tone} title="Aviso" />);

      expect(screen.getByRole('status')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    }
  });

  it('does not interrupt for a danger that was already there', () => {
    render(<Banner tone="danger" title="Falha do backup" announce={false} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the actions only when given', () => {
    const { rerender } = render(<Banner tone="pending" title="Nova versão do jogo" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    rerender(
      <Banner
        tone="pending"
        title="Nova versão do jogo"
        actions={<a href="#detalhes">Ver detalhes</a>}
      />,
    );

    expect(screen.getByRole('link', { name: 'Ver detalhes' })).toBeInTheDocument();
  });

  it('lets a notice replace the icon of its tone', () => {
    const { container } = render(
      <Banner tone="neutral" title="Sem comunicação" icon={<svg data-testid="custom" />} />,
    );

    expect(screen.getByTestId('custom')).toBeInTheDocument();
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <div>
        {TONES.map((tone) => (
          <Banner
            key={tone}
            tone={tone}
            title="Título"
            description="Texto de apoio."
            actions={<a href="#detalhes">Ver detalhes</a>}
          />
        ))}
      </div>,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
