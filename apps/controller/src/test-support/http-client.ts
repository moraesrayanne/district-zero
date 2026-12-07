import { request, type IncomingMessage } from 'node:http';

export interface RawOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

// fetch() normalizes the path ("/state/../start", "//state") before it leaves, which would hide
// exactly what the router has to refuse.
export function open(
  port: number,
  path: string,
  options: RawOptions = {},
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers: options.headers },
      resolve,
    );
    req.on('error', reject);
    req.end(options.body);
  });
}

export async function send(port: number, path: string, options: RawOptions = {}) {
  const res = await open(port, path, options);
  let text = '';
  for await (const chunk of res) text += String(chunk);
  return {
    status: res.statusCode ?? 0,
    headers: res.headers,
    text,
    json: () => JSON.parse(text) as unknown,
  };
}
