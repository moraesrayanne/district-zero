// A path that is not inside the folder it was asked for. Never carries the path: it may hold a
// name from the host.
export class FileAccessError extends Error {
  readonly code = 'PATH_NOT_ALLOWED';

  constructor(message = 'The path is not inside the allowed folder') {
    super(message);
    this.name = 'FileAccessError';
  }
}
