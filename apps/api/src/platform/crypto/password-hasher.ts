import { argon2, randomBytes, timingSafeEqual, type Argon2Parameters } from 'node:crypto';
import { promisify } from 'node:util';
import { type PasswordHasher } from '../../modules/auth/ports';

const deriveKey = promisify(argon2);

// OWASP minimum for argon2id (Password Storage Cheat Sheet): 19 MiB, 2 passes, 1 lane. The
// parameters travel inside every hash, so raising them later only makes `needsRehash` true.
export const ARGON2_PARAMS = { memory: 19456, passes: 2, parallelism: 1 } as const;

// The VPS is shared and each computation holds its memory (19 MiB) while it runs.
export const MAX_CONCURRENT_HASHES = 2;

const SALT_BYTES = 16;
const HASH_BYTES = 32;
const ARGON2_VERSION = 19;

const PHC_PATTERN =
  /^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

interface ParsedHash {
  version: number;
  memory: number;
  passes: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
}

function parseHash(phc: string): ParsedHash | undefined {
  const match = PHC_PATTERN.exec(phc);
  if (!match) return undefined;
  const [, version, memory, passes, parallelism, salt, hash] = match;
  return {
    version: Number(version),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    salt: Buffer.from(salt ?? '', 'base64'),
    hash: Buffer.from(hash ?? '', 'base64'),
  };
}

// PHC strings carry base64 without the padding.
const encode = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

function createLimiter(maxConcurrent: number) {
  let running = 0;
  const waiting: (() => void)[] = [];

  return async function limited<T>(task: () => Promise<T>): Promise<T> {
    if (running < maxConcurrent) running++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    // A waiting task inherits the slot of the one that finished, so `running` stays as it is.
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

export interface PasswordHasherOptions {
  params?: Pick<Argon2Parameters, 'memory' | 'passes' | 'parallelism'>;
  maxConcurrent?: number;
}

export function createPasswordHasher({
  params = ARGON2_PARAMS,
  maxConcurrent = MAX_CONCURRENT_HASHES,
}: PasswordHasherOptions = {}): PasswordHasher {
  const limited = createLimiter(maxConcurrent);

  const derive = (password: string, salt: Buffer, tagLength: number, cost: typeof params) =>
    limited(() => deriveKey('argon2id', { message: password, nonce: salt, tagLength, ...cost }));

  return {
    async hash(password) {
      const salt = randomBytes(SALT_BYTES);
      const key = await derive(password, salt, HASH_BYTES, params);
      const { memory, passes, parallelism } = params;
      return `$argon2id$v=${ARGON2_VERSION}$m=${memory},t=${passes},p=${parallelism}$${encode(salt)}$${encode(key)}`;
    },

    async verify(hash, password) {
      const parsed = parseHash(hash);
      if (parsed?.version !== ARGON2_VERSION) return false;
      const { memory, passes, parallelism } = parsed;
      const cost = { memory, passes, parallelism };
      const key = await derive(password, parsed.salt, parsed.hash.length, cost);
      return timingSafeEqual(key, parsed.hash);
    },

    needsRehash(hash) {
      const parsed = parseHash(hash);
      if (parsed?.version !== ARGON2_VERSION) return true;
      return (
        parsed.memory !== params.memory ||
        parsed.passes !== params.passes ||
        parsed.parallelism !== params.parallelism
      );
    },
  };
}
