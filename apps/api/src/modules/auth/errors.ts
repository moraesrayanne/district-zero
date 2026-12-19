export class UsernameTakenError extends Error {
  constructor(readonly username: string) {
    super('username already taken');
    this.name = 'UsernameTakenError';
  }
}

export class InvalidUsernameError extends Error {
  constructor() {
    super('invalid username');
    this.name = 'InvalidUsernameError';
  }
}

export class SecretDecryptionError extends Error {
  constructor(options?: ErrorOptions) {
    super('the stored secret cannot be decrypted: wrong DZ_TOTP_KEY or damaged data', options);
    this.name = 'SecretDecryptionError';
  }
}

export class UserNotFoundError extends Error {
  constructor(readonly userId: number) {
    super('user not found');
    this.name = 'UserNotFoundError';
  }
}

export class LastAdminError extends Error {
  constructor(readonly userId: number) {
    super('the last administrator cannot be demoted');
    this.name = 'LastAdminError';
  }
}

export class UnknownRoleError extends Error {
  constructor(
    readonly userId: number,
    readonly role: unknown,
  ) {
    super(`user ${userId} has a profile that no code knows`);
    this.name = 'UnknownRoleError';
  }
}
