// Never import this from the web app: it must stay out of the browser bundle.
import { z } from 'zod';

export const ControllerHealthResponse = z.object({
  status: z.literal('ok'),
});
export type ControllerHealthResponse = z.infer<typeof ControllerHealthResponse>;
