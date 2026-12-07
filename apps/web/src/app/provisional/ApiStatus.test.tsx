import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiStatus } from './ApiStatus';

describe('ApiStatus', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the API as unavailable when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));

    render(<ApiStatus />);

    expect(await screen.findByText('API: indisponível')).toBeInTheDocument();
  });

  it('shows the API as available when the health check answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ status: 'ok' }) }),
    );

    render(<ApiStatus />);

    expect(await screen.findByText('API: disponível')).toBeInTheDocument();
  });
});
