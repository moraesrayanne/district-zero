import { z } from 'zod';
import { type GameBuildSource } from '../../modules/alerts/ports';

export const STEAMCMD_INFO_URL = 'https://api.steamcmd.net/v1/info';
export const LATEST_BUILD_TIMEOUT_MS = 10_000;
// The real answer is about 3 KB; anything much bigger is not the one we asked for.
export const LATEST_BUILD_MAX_BYTES = 256 * 1024;

export interface GameBuildSourceOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  baseUrl?: string;
}

const Branch = z.looseObject({
  buildid: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
});

// Only the fields that are read. `data` is keyed by the app id.
const InfoResponse = z.looseObject({
  status: z.literal('success'),
  data: z.record(
    z.string(),
    z.looseObject({
      depots: z.looseObject({ branches: z.record(z.string(), Branch) }).optional(),
    }),
  ),
});

interface BodyReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(): Promise<void>;
}

// Reads the body in pieces and gives up above the limit, so a huge answer never sits in memory.
async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) throw new Error('the answer has no body');
  const reader = response.body.getReader() as BodyReader;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('the answer is too big');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// The request carries the number of the app and nothing else: no key, no cookie and nothing about
// the server, the players or the VPS. The errors say what failed, never the answer.
export function createGameBuildSource(options: GameBuildSourceOptions = {}): GameBuildSource {
  const {
    fetch: fetcher = fetch,
    timeoutMs = LATEST_BUILD_TIMEOUT_MS,
    maxBytes = LATEST_BUILD_MAX_BYTES,
    baseUrl = STEAMCMD_INFO_URL,
  } = options;

  return {
    async latestBuildId(appId, branch) {
      const response = await fetcher(`${baseUrl}/${appId}`, {
        headers: { accept: 'application/json', 'user-agent': 'district-zero' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`the source answered ${response.status}`);

      const text = await readLimited(response, maxBytes);
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        // The message of a JSON error quotes the start of the text.
        throw new Error('the answer is not JSON');
      }
      const parsed = InfoResponse.safeParse(body);
      if (!parsed.success) throw new Error('the answer is not the one expected');
      const found = parsed.data.data[String(appId)]?.depots?.branches[branch];
      return found?.buildid ?? null;
    },
  };
}
