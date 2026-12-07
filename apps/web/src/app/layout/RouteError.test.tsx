import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureAxe } from 'vitest-axe';

import { RouteError } from './RouteError';

const axe = configureAxe({ rules: { 'color-contrast': { enabled: false } } });

describe('RouteError', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers to reload the page', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });

    render(<RouteError />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Recarregar a página' }));

    expect(reload).toHaveBeenCalledOnce();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<RouteError />);

    expect(await axe(container)).toHaveNoViolations();
  });
});
