import { z } from 'zod';
import { Alert, AlertId } from '../domain/alerts';

// GET /api/alerts (and the event `alerts`): the whole list, already ordered.
export const AlertsResponse = z.strictObject({ alerts: z.array(Alert) });
export type AlertsResponse = z.infer<typeof AlertsResponse>;

// POST /api/alerts/:id/ack answers 204 and has no body.
export const AlertParams = z.strictObject({ id: AlertId });
export type AlertParams = z.infer<typeof AlertParams>;
