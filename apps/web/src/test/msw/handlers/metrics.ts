import { http, HttpResponse } from 'msw';

import { makeMetricsHistory } from '../factories';

// No recent sample (the Painel then says "Sem atualização") and a flat history of the last hour.
// A test that is about the numbers sets its own with server.use().
export const metricsHandlers = [
  http.get('/api/metrics/current', () => HttpResponse.json({ sample: null })),
  http.get('/api/metrics/history', ({ request }) => {
    const range = new URL(request.url).searchParams.get('range');
    return HttpResponse.json(
      makeMetricsHistory({ range: range === '24h' || range === '7d' ? range : '1h' }),
    );
  }),
];
