export interface PasswordHasher {
  // A PHC string ($argon2id$v=19$m=…,t=…,p=…$salt$hash) with a fresh random salt.
  hash(password: string): Promise<string>;
  // False for a wrong password and also for a hash that is not one of ours.
  verify(hash: string, password: string): Promise<boolean>;
  // True when the hash was made with other parameters than the current ones: the caller redoes it
  // after a correct login, the only moment the password is at hand.
  needsRehash(hash: string): boolean;
}

// Encrypts what must not be readable in a copy of the database alone, such as the TOTP secret.
export interface SecretCipher {
  // A text that carries its own version, IV and tag; the same input gives a different text each time.
  encrypt(plaintext: string): string;
  // Throws SecretDecryptionError for a wrong key, a damaged text or one of an unknown version.
  decrypt(stored: string): string;
}
