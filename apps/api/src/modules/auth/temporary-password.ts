import { randomInt } from 'node:crypto';

// 32 symbols without the look-alikes (0/O, 1/I/l): 5 bits each, 16 of them are 80 bits.
export const TEMPORARY_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const GROUPS = 4;
const GROUP_LENGTH = 4;

// Four groups of four ("K7QX-M2PA-9WNT-4HCV"), easy to dictate over the phone and to type.
export function generateTemporaryPassword(): string {
  const group = () =>
    Array.from(
      { length: GROUP_LENGTH },
      () => TEMPORARY_PASSWORD_ALPHABET[randomInt(TEMPORARY_PASSWORD_ALPHABET.length)],
    ).join('');
  return Array.from({ length: GROUPS }, group).join('-');
}
