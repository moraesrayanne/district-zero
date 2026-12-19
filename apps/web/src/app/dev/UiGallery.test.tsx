import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { axe } from '@/test/axe';
import { renderApp } from '@/test/render-app';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('UI gallery (/dev/ui)', () => {
  it('shows every primitive and shared component in development', async () => {
    await renderApp('/dev/ui');

    // The gallery is a lazy chunk: under the load of the whole suite 1 s is not always enough.
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Galeria de componentes' },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
    const sections = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(sections).toEqual([
      'Tokens: cor, tipografia, espaço, raio, elevação',
      'Button',
      'StatusBadge',
      'Banner',
      'ConfirmDialog e BottomSheet',
      'Dialog e Drawer (primitivos)',
      'EmptyState',
      'NumberField',
      'Select',
      'Switch',
      'Tabs',
      'Tooltip',
      'Toast',
      'Skeleton',
      'OtpInput',
      'Logo e ícones do menu',
    ]);
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderApp('/dev/ui');
    await screen.findByRole('heading', { level: 1, name: 'Galeria de componentes' });

    expect(await axe(container)).toHaveNoViolations();
  });

  it('answers as an unknown address in production', async () => {
    vi.stubEnv('DEV', false);

    await renderApp('/dev/ui');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Página não encontrada' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Galeria de componentes')).not.toBeInTheDocument();
  });
});
