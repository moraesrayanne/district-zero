import { randomInt } from 'node:crypto';

const LOOK_ALIKES = new Set(['0', 'O', '1', 'I', 'l']);

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
const DIGITS = Array.from({ length: 10 }, (_, i) => String(i));

// Letters and digits minus the look-alikes: 32 symbols, 5 bits each, so 16 of them are 80 bits.
export const UNAMBIGUOUS_SYMBOLS = [...LETTERS, ...DIGITS].filter(
  (symbol) => !LOOK_ALIKES.has(symbol),
);

const GROUPS = 4;
const GROUP_LENGTH = 4;

// Four groups of four ("K7QX-M2PA-9WNT-4HCV"), easy to dictate over the phone and to type.
export function generateTemporaryPassword(): string {
  const group = () =>
    Array.from(
      { length: GROUP_LENGTH },
      () => UNAMBIGUOUS_SYMBOLS[randomInt(UNAMBIGUOUS_SYMBOLS.length)],
    ).join('');
  return Array.from({ length: GROUPS }, group).join('-');
}
