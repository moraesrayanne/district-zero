import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '@/test/render';

import { NavItem } from './NavItem';

describe('NavItem', () => {
  it('is a link to its route when it has one', async () => {
    await renderWithProviders(<NavItem to="/mods" icon={<svg />} label="Mods" />);

    expect(screen.getByRole('link', { name: 'Mods' })).toHaveAttribute('href', '/mods');
  });

  it('is an item that does not open when it has no route', () => {
    render(<NavItem icon={<svg />} label="Backups" />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Backups')).toHaveAttribute('aria-disabled', 'true');
  });

  it('reads the badge as pending changes, and leaves it out at zero', async () => {
    const { unmount } = await renderWithProviders(
      <NavItem to="/mods" icon={<svg />} label="Mods" badge={3} />,
    );
    expect(screen.getByRole('link', { name: /Mods.*3.*mudanças pendentes/ })).toBeInTheDocument();
    unmount();

    await renderWithProviders(<NavItem to="/mods" icon={<svg />} label="Mods" badge={0} />);
    expect(screen.getByRole('link', { name: 'Mods' })).toBeInTheDocument();
  });
});
