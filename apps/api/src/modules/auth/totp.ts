import { createHmac, timingSafeEqual } from 'node:crypto';

// RFC 6238 with the parameters every authenticator app supports: changing any of them would
// silently break the apps of the people who already enrolled.
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
// The current step and one on each side: tolerates up to 30 s of clock drift on the phone.
export const TOTP_WINDOW = 1;
export const TOTP_SECRET_BYTES = 20;
export const TOTP_ISSUER = 'District Zero';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// RFC 4648 without padding, the form authenticator apps expect.
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text: string): Buffer {
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of text) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new Error('not a Base32 text');
    value = (value << 5) | index;
    bits += 5;
    if (bits < 8) continue;
    bytes.push((value >>> (bits - 8)) & 255);
    bits -= 8;
    value &= (1 << bits) - 1;
  }
  return Buffer.from(bytes);
}

// The number of whole periods since the Unix epoch: what the code is derived from.
export function timeStep(now: Date): number {
  return Math.floor(now.getTime() / 1000 / TOTP_PERIOD_SECONDS);
}

// The code of one time step (HOTP, RFC 4226, with the step as the counter).
export function generateTotp(secret: Uint8Array, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = digest.readUInt8(digest.length - 1) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

function sameCode(expected: string, received: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface VerifyTotpInput {
  secret: Uint8Array;
  code: string;
  now: Date;
  // The step of the last code accepted for this account, if any.
  lastStep: number | null;
}

// The step the code belongs to, or undefined when it is wrong or was already used. A step is
// usable only if it is greater than the last accepted one, so a code works once, and never
// after a newer one was used.
export function verifyTotp({ secret, code, now, lastStep }: VerifyTotpInput): number | undefined {
  const current = timeStep(now);
  let accepted: number | undefined;
  // Every step is compared, whatever the result, so the time taken does not say which one matched.
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    if (step < 0) continue;
    const matches = sameCode(generateTotp(secret, step), code);
    if (matches && (lastStep === null || step > lastStep)) accepted = step;
  }
  return accepted;
}

export interface OtpauthUriInput {
  username: string;
  // The Base32 text, as shown to the person.
  secret: string;
  issuer?: string;
}

// The "Key Uri Format" of the authenticator apps. The QR code is drawn by the front end.
// Spaces must be %20 (not "+"), so the pieces are escaped one by one instead of by URLSearchParams.
export function buildOtpauthUri({
  username,
  secret,
  issuer = TOTP_ISSUER,
}: OtpauthUriInput): string {
  const escapedIssuer = encodeURIComponent(issuer);
  const label = `${escapedIssuer}:${encodeURIComponent(username)}`;
  const query = [
    `secret=${secret}`,
    `issuer=${escapedIssuer}`,
    'algorithm=SHA1',
    `digits=${TOTP_DIGITS}`,
    `period=${TOTP_PERIOD_SECONDS}`,
  ].join('&');
  return `otpauth://totp/${label}?${query}`;
}
