import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { http, HttpResponse, server } from '@/test/msw';

import { ApiStatus } from './ApiStatus';

describe('ApiStatus', () => {
  it('shows the API as available with the default health handler', async () => {
    render(<ApiStatus />);

    expect(await screen.findByText('API: disponível')).toBeInTheDocument();
  });

  it('shows the API as unavailable when the health check answers 502', async () => {
    server.use(http.get('/api/health', () => new HttpResponse(null, { status: 502 })));

    render(<ApiStatus />);

    expect(await screen.findByText('API: indisponível')).toBeInTheDocument();
  });

  it('shows the API as unavailable when the network fails', async () => {
    server.use(http.get('/api/health', () => HttpResponse.error()));

    render(<ApiStatus />);

    expect(await screen.findByText('API: indisponível')).toBeInTheDocument();
  });
});
