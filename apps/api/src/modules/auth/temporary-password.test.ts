import { describe, expect, it } from 'vitest';
import { TEMPORARY_PASSWORD_ALPHABET, generateTemporaryPassword } from './temporary-password';

describe('generateTemporaryPassword', () => {
  it('has four groups of four symbols from the alphabet', () => {
    expect(generateTemporaryPassword()).toMatch(
      /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/,
    );
  });

  it('has 32 distinct symbols and none that looks like another', () => {
    expect(new Set(TEMPORARY_PASSWORD_ALPHABET).size).toBe(32);
    for (const lookAlike of ['0', 'O', '1', 'I', 'l']) {
      expect(TEMPORARY_PASSWORD_ALPHABET).not.toContain(lookAlike);
    }
  });

  it('does not repeat in 1,000 passwords', () => {
    const passwords = new Set(Array.from({ length: 1000 }, generateTemporaryPassword));

    expect(passwords.size).toBe(1000);
  });

  it('uses every symbol of the alphabet', () => {
    const seen = new Set(
      Array.from({ length: 200 }, generateTemporaryPassword).join('').replaceAll('-', ''),
    );

    expect(seen.size).toBe(32);
  });
});
