export interface Session {
  username: string;
}

// The router context carries this. E3-10 replaces the provisional source with the real query.
export interface SessionSource {
  get(): Promise<Session | null>;
  signOut(): Promise<void>;
}
