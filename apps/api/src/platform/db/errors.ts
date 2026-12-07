// Startup failures the operator can act on. The message is for the log and says what to do.
export class DatabaseStartupError extends Error {
  override name = 'DatabaseStartupError';
}
