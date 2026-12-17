import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';

import type { WorldGroup } from '../types';

import { ModGroupHeader } from './ModGroupHeader';

const group = (extra: Partial<WorldGroup> = {}): WorldGroup => ({
  name: 'Mod de exemplo',
  settings: [],
  ...extra,
});

describe('ModGroupHeader', () => {
  it('links to the page of the mod in the Workshop, in another tab, with the tile', async () => {
    const { container } = render(
      <ModGroupHeader group={group({ abbr: 'ME', workshopId: '1111111111' })} />,
    );

    const link = screen.getByRole('link', { name: /Ver Mod de exemplo na Workshop/ });
    expect(link).toHaveAttribute(
      'href',
      'https://steamcommunity.com/sharedfiles/filedetails/?id=1111111111',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('Ver na Workshop');
    expect(screen.getByRole('heading', { name: 'Mod de exemplo' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no link for a table the catalog does not know', async () => {
    const { container } = render(<ModGroupHeader group={group({ name: 'UnknownMod' })} />);

    expect(screen.getByRole('heading', { name: 'UnknownMod' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
