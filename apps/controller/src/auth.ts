import { createHash, timingSafeEqual } from 'node:crypto';

// Visible ASCII after exactly one space: extra spaces or an empty token never match.
const BEARER = /^bearer ([\x21-\x7e]+)$/i;

export function digestSecret(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

// Both sides are hashed first, so the comparison always sees 32 bytes and neither the
// secret's length nor its prefix leaks through timing.
export function isAuthorized(header: string | undefined, secretDigest: Buffer): boolean {
  if (header === undefined) return false;
  const token = BEARER.exec(header)?.[1];
  if (token === undefined) return false;
  return timingSafeEqual(digestSecret(token), secretDigest);
}
