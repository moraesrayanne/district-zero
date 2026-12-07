import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureAxe } from 'vitest-axe';

import { App } from './App';

// jsdom computes no colors, so the contrast rule can only produce noise; theme.test.ts covers it.
const axe = configureAxe({ rules: { 'color-contrast': { enabled: false } } });

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the API as unavailable when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    render(<App />);

    expect(await screen.findByText('API: indisponível')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    const { container } = render(<App />);
    await screen.findByText('API: indisponível');

    expect(await axe(container)).toHaveNoViolations();
  });
});
