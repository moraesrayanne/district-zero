import { createServer, type ServerResponse } from "node:http";

import { ControllerHealthResponse } from "@dz/shared/controller";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

// Fixed allowlist of routes: anything else is a 404.
const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    sendJson(res, 200, ControllerHealthResponse.parse({ status: "ok" }));
    return;
  }
  res.writeHead(404).end();
});

server.listen(port, host, () => {
  console.log(`controller listening on http://${host}:${port}`);
});
