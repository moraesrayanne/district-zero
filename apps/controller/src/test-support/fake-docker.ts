import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface SeenRequest {
  method: string;
  url: string;
}

export type FakeDockerHandler = (req: IncomingMessage, res: ServerResponse) => void;

export interface FakeDocker {
  socketPath: string;
  seen: SeenRequest[];
  close(): Promise<void>;
}

// A named pipe on Windows, a socket file elsewhere: both are what `socketPath` accepts.
export function temporarySocketPath(): string {
  const name = `dz-fake-docker-${randomUUID()}`;
  if (process.platform === 'win32') return `\\\\.\\pipe\\${name}`;
  return join(tmpdir(), `${name}.sock`);
}

export function reply(res: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json' }).end(payload);
}

export async function startFakeDocker(handler: FakeDockerHandler): Promise<FakeDocker> {
  const seen: SeenRequest[] = [];
  const server: Server = createServer((req, res) => {
    seen.push({ method: req.method ?? '', url: req.url ?? '' });
    handler(req, res);
  });
  const socketPath = temporarySocketPath();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  return {
    socketPath,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
