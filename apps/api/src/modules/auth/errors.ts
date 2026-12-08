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
