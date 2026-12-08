import { render, screen } from '@testing-library/react';
import { InboxIcon } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { EmptyState } from './EmptyState';

describe('EmptyState', () => {
  it('shows the title as a heading, the text and the action', () => {
    render(
      <EmptyState
        icon={<InboxIcon />}
        title="Nenhuma atividade ainda"
        description="As ações vão aparecer aqui."
        actions={<button>Atualizar</button>}
      />,
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Nenhuma atividade ainda' }),
    ).toBeVisible();
    expect(screen.getByText('As ações vão aparecer aqui.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeVisible();
  });

  it('lets the screen choose the heading level and leaves out the optional parts', () => {
    const { container } = render(
      <EmptyState icon={<InboxIcon />} title="Sem mods" headingAs="h3" />,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Sem mods' })).toBeVisible();
    expect(container.querySelector('p')).not.toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(
      <EmptyState
        icon={<InboxIcon />}
        title="Sem mods"
        description="Instale o primeiro mod."
        actions={<button>Instalar</button>}
      />,
    );

    expect(await axe(container)).toHaveNoViolations();
  });
});
