// The Steam Workshop did not answer: the search is out, the installed mods still work.
export class SteamUnavailableError extends Error {
  constructor(
    // When the last attempt was made (ISO).
    readonly at: string,
    readonly timeoutSeconds: number,
  ) {
    super('The Steam Workshop is not responding');
    this.name = 'SteamUnavailableError';
  }
}
