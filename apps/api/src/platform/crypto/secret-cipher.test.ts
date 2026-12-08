import { describe, expect, it } from 'vitest';
import { SecretDecryptionError } from '../../modules/auth/errors';
import { createSecretCipher } from './secret-cipher';

// Values made by code: nothing here looks like a real key.
const KEY = Buffer.alloc(32, 7).toString('base64');
const OTHER_KEY = Buffer.alloc(32, 9).toString('base64');
const PLAINTEXT = 'MZXW6YTBOI'.repeat(3);

const cipher = createSecretCipher(KEY);

describe('createSecretCipher', () => {
  it('decrypts what it encrypted', () => {
    expect(cipher.decrypt(cipher.encrypt(PLAINTEXT))).toBe(PLAINTEXT);
  });

  it.each(['', 'a', 'ação com acentos e emoji 🎲'])('round-trips %j', (text) => {
    expect(cipher.decrypt(cipher.encrypt(text))).toBe(text);
  });

  it('writes the version, the IV, the tag and the data, and never the plaintext', () => {
    const stored = cipher.encrypt(PLAINTEXT);

    expect(stored).toMatch(/^v1\.[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\.[A-Za-z0-9+/]+=*$/);
    expect(stored).not.toContain(PLAINTEXT);
  });

  it('uses a new IV on every write', () => {
    const [first, second] = [cipher.encrypt(PLAINTEXT), cipher.encrypt(PLAINTEXT)];

    expect(first).not.toBe(second);
    expect(first.split('.')[1]).not.toBe(second.split('.')[1]);
  });

  it('fails with a clear error under another key', () => {
    const stored = cipher.encrypt(PLAINTEXT);

    expect(() => createSecretCipher(OTHER_KEY).decrypt(stored)).toThrow(SecretDecryptionError);
    expect(() => createSecretCipher(OTHER_KEY).decrypt(stored)).toThrow(/DZ_TOTP_KEY/);
  });

  it('fails when any part was changed', () => {
    const [version, iv, tag, data] = cipher.encrypt(PLAINTEXT).split('.') as [
      string,
      string,
      string,
      string,
    ];
    const flip = (part: string) => `${part.startsWith('A') ? 'B' : 'A'}${part.slice(1)}`;

    for (const changed of [
      [version, flip(iv), tag, data],
      [version, iv, flip(tag), data],
      [version, iv, tag, flip(data)],
      [version, iv, tag, data.slice(4)],
    ]) {
      expect(() => cipher.decrypt(changed.join('.'))).toThrow(SecretDecryptionError);
    }
  });

  it.each(['', 'texto qualquer', 'v2.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA', 'v1.a.b.c'])(
    'refuses %j as a stored text',
    (stored) => {
      expect(() => cipher.decrypt(stored)).toThrow(SecretDecryptionError);
    },
  );

  it('keeps the plaintext out of the error', () => {
    const stored = cipher.encrypt(PLAINTEXT);
    const error = (() => {
      try {
        createSecretCipher(OTHER_KEY).decrypt(stored);
      } catch (caught) {
        return caught as Error;
      }
    })();

    expect(error?.message).not.toContain(PLAINTEXT);
    expect(error?.message).not.toContain(KEY);
  });

  it.each([Buffer.alloc(16, 1), Buffer.alloc(33, 1), Buffer.alloc(0)])(
    'refuses a key of %s bytes',
    (key) => {
      expect(() => createSecretCipher(key.toString('base64'))).toThrow(/32 bytes/);
    },
  );
});
