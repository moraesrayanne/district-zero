import type { Alert } from '@dz/shared';
import { http, HttpResponse } from 'msw';

import { makeErrorResponse } from '../factories';

// The alerts of the simulated API: none at first. A test fills them with set(); the marks of a
// failure go into acks(), and a marked failure leaves the list, as it does for both people.
let alerts: Alert[] = [];
let acks: string[] = [];
let ackError: { status: number; code: 'INTERNAL_ERROR' | 'NOT_FOUND' } | null = null;

export const alertsState = {
  alerts: () => alerts,
  acks: () => acks,
  set(next: Alert[]) {
    alerts = next;
  },
  // The next marks fail with this status and code.
  failAcks(status: number, code: 'INTERNAL_ERROR' | 'NOT_FOUND') {
    ackError = { status, code };
  },
  reset() {
    alerts = [];
    acks = [];
    ackError = null;
  },
};

export const alertsHandlers = [
  http.get('/api/alerts', () => HttpResponse.json({ alerts })),

  http.post('/api/alerts/:id/ack', ({ params }) => {
    if (ackError) {
      return HttpResponse.json(makeErrorResponse({ code: ackError.code }), {
        status: ackError.status,
      });
    }
    const id = decodeURIComponent(String(params.id));
    acks.push(id);
    alerts = alerts.filter((alert) => alert.id !== id);
    return new HttpResponse(null, { status: 204 });
  }),
];
