// Private contract between the API and the controller.
// Only the API and the controller import this entry point; the web app never does.
import { z } from "zod";

/** Response of the controller's `GET /health`. */
export const ControllerHealthResponse = z.object({
  status: z.literal("ok"),
});
export type ControllerHealthResponse = z.infer<typeof ControllerHealthResponse>;
