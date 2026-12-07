import { QueryObserver, type QueryClient } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { axe } from '@/test/axe';
import { http, HttpResponse, makeHealthResponse, mockServerEvents, server } from '@/test/msw';
import { renderApp } from '@/test/render-app';

const OFFLINE_MESSAGE = 'Sem conexão com o servidor. Tentando reconectar…';

function countProbeRequests() {
  const count = { value: 0 };
  server.use(
    http.get('/api/probe', () => {
      count.value += 1;
      return HttpResponse.json(makeHealthResponse());
    }),
  );
  return count;
}

// An observer keeps the query active, like a mounted screen would.
function watchProbe(queryClient: QueryClient) {
  const observer = new QueryObserver(queryClient, {
    queryKey: ['probe'],
    queryFn: async () => (await fetch('/api/probe')).json() as Promise<unknown>,
  });
  return observer.subscribe(() => undefined);
}

describe('the connection to the server events', () => {
  it('shows no warning while the stream is up', async () => {
    const stream = mockServerEvents();
    await renderApp('/');
    await stream.waitForConnection();

    expect(stream.connections).toBe(1);
    expect(screen.queryByText(OFFLINE_MESSAGE)).not.toBeInTheDocument();
  });

  it('shows the warning when the stream drops, and refetches and hides it when it returns', async () => {
    const stream = mockServerEvents();
    const requests = countProbeRequests();
    const { queryClient, container } = await renderApp('/');
    const unsubscribe = watchProbe(queryClient);
    await stream.waitForConnection();
    await waitFor(() => expect(requests.value).toBe(1));

    stream.drop();

    expect(await screen.findByText(OFFLINE_MESSAGE)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    stream.restore();

    await waitFor(() => expect(screen.queryByText(OFFLINE_MESSAGE)).not.toBeInTheDocument());
    await waitFor(() => expect(requests.value).toBe(2));
    unsubscribe();
  });
});
