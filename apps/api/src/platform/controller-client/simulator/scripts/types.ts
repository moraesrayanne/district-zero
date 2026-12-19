// A scenario is a short script of what the game writes and when, counted in milliseconds from
// the moment the container starts. The simulator divides the offsets by its speed factor.
export interface ScriptLine {
  atMs: number;
  text: string;
  stream?: 'stdout' | 'stderr';
}

export interface Script {
  lines: readonly ScriptLine[];
  // The container stops by itself at this offset. With `restart` the restart policy
  // (unless-stopped) brings it back, running the normal script, or this same one with `again`
  // (a failure that does not go away by itself, so the container restarts in a loop).
  exit?: { atMs: number; code: number; restart?: boolean; again?: boolean };
}
