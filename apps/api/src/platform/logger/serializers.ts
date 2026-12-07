interface RequestLike {
  id?: unknown;
  method?: string;
  url?: string;
  routeOptions?: { url?: string };
}

interface ReplyLike {
  statusCode?: number;
}

// Only what is needed to follow a request: no headers, no body, no IP. The query string is
// dropped because it can carry search terms.
export function serializeRequest(request: RequestLike) {
  const path = request.routeOptions?.url ?? request.url?.split('?')[0];
  return { id: request.id, method: request.method, route: path };
}

export function serializeResponse(reply: ReplyLike) {
  return { statusCode: reply.statusCode };
}
