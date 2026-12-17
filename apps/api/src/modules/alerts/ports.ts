// The only way the API asks which build of the game is the latest (ADR-0014): the real adapter,
// the one that answers from a recorded file and the tests implement it.
export interface GameBuildSource {
  // The latest `buildid` of the branch on Steam; null when the branch is not in the answer (for
  // example, one with a password). Throws for any other failure: the caller stays quiet about it.
  latestBuildId(appId: number, branch: string): Promise<string | null>;
}
