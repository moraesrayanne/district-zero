import { createServer, type Server, type ServerResponse } from 'node:http';

import { ControllerHealthResponse } from '@dz/shared/controller';

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

export function buildServer(): Server {
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      sendJson(res, 200, ControllerHealthResponse.parse({ status: 'ok' }));
      return;
    }
    res.writeHead(404).end();
  });
}
