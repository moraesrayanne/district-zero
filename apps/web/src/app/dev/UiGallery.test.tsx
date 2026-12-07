import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { renderApp } from '@/test/render-app';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('UI gallery (/dev/ui)', () => {
  it('shows every primitive in development', async () => {
    await renderApp('/dev/ui');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Galeria de primitivos' }),
    ).toBeInTheDocument();
    const sections = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(sections).toEqual([
      'Button',
      'Dialog e Drawer',
      'Select',
      'Switch',
      'Tabs',
      'Tooltip',
      'Toast',
      'Skeleton',
      'InputOTP',
    ]);
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderApp('/dev/ui');
    await screen.findByRole('heading', { level: 1, name: 'Galeria de primitivos' });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('answers as an unknown address in production', async () => {
    vi.stubEnv('DEV', false);

    await renderApp('/dev/ui');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Página não encontrada' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Galeria de primitivos')).not.toBeInTheDocument();
  });
});
