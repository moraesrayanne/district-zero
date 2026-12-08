export interface PasswordHasher {
  // A PHC string ($argon2id$v=19$m=…,t=…,p=…$salt$hash) with a fresh random salt.
  hash(password: string): Promise<string>;
  // False for a wrong password and also for a hash that is not one of ours.
  verify(hash: string, password: string): Promise<boolean>;
  // True when the hash was made with other parameters than the current ones: the caller redoes it
  // after a correct login, the only moment the password is at hand.
  needsRehash(hash: string): boolean;
}
