import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

function renderTooltip() {
  return render(
    <Tooltip>
      <TooltipTrigger asChild>
        <button>Ajuda</button>
      </TooltipTrigger>
      <TooltipContent>Explica o botão.</TooltipContent>
    </Tooltip>,
  );
}

describe('Tooltip', () => {
  it('opens when the trigger gets the keyboard focus and closes with Esc', async () => {
    const user = userEvent.setup();
    renderTooltip();

    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Explica o botão.');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens on hover', async () => {
    const user = userEvent.setup();
    renderTooltip();

    await user.hover(screen.getByRole('button', { name: 'Ajuda' }));

    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
  });

  it('describes the trigger while open and has no accessibility violations', async () => {
    const user = userEvent.setup();
    const { baseElement } = renderTooltip();

    await user.tab();
    await screen.findByRole('tooltip');

    expect(screen.getByRole('button', { name: 'Ajuda' })).toHaveAccessibleDescription(
      'Explica o botão.',
    );
    expect(await axe(baseElement)).toHaveNoViolations();
  });
});
