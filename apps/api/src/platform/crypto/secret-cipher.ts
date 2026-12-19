import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { SecretDecryptionError } from '../../modules/auth/errors';
import { type SecretCipher } from '../../modules/auth/ports';

const ALGORITHM = 'aes-256-gcm';
export const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
// Part of the stored text, so a later change of algorithm or layout can still read the old ones.
const VERSION = 'v1';

// version.iv.tag.data, each part in base64: 16 characters for the 12-byte IV and 22 plus "=="
// for the 16-byte tag, the only sizes this cipher writes.
const STORED_PATTERN = /^v1\.([A-Za-z0-9+/]{16})\.([A-Za-z0-9+/]{22}==)\.([A-Za-z0-9+/]*={0,2})$/;

// The key is the base64 text of the environment variable (32 bytes once decoded).
export function createSecretCipher(base64Key: string): SecretCipher {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== KEY_BYTES) throw new Error(`the cipher key must have ${KEY_BYTES} bytes`);

  return {
    encrypt(plaintext) {
      // A fresh IV for every write: reusing one with the same key breaks GCM.
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const parts = [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64'));
      return [VERSION, ...parts].join('.');
    },

    decrypt(stored) {
      const match = STORED_PATTERN.exec(stored);
      if (!match) throw new SecretDecryptionError();
      const [, ivText = '', tagText = '', dataText = ''] = match;

      try {
        const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivText, 'base64'), {
          authTagLength: TAG_BYTES,
        });
        decipher.setAuthTag(Buffer.from(tagText, 'base64'));
        const data = Buffer.from(dataText, 'base64');
        return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
      } catch (error) {
        throw new SecretDecryptionError({ cause: error });
      }
    },
  };
}
