import { LogController, type FastifyReply, type FastifyRequest } from 'fastify';

const HEALTH_PATH = '/api/health';

export const requestPath = (request: FastifyRequest) => request.url.split('?')[0];
const isHealthCheck = (request: FastifyRequest) => requestPath(request) === HEALTH_PATH;

// The provisional page polls /api/health every 5 seconds; at info level that would bury the
// real events, so those two lines drop to debug.
export class ApiLogController extends LogController {
  override incomingRequest(request: FastifyRequest, reply: FastifyReply) {
    if (!isHealthCheck(request)) return super.incomingRequest(request, reply);

    request.log.debug({ req: request }, 'incoming request');
  }

  override requestCompleted(
    error: Error | null | undefined,
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    if (error || !isHealthCheck(request)) return super.requestCompleted(error, request, reply);

    reply.log.debug({ res: reply, responseTime: reply.elapsedTime }, 'request completed');
  }
}
