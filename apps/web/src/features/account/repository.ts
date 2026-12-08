import { createMockAccountRepository } from './mock/repository';
import type { AccountOverview, ChangePasswordRequest } from './types';

// What the Conta screen needs from the server. The sample data and, later, the account API (E9)
// both implement it, so connecting the real one changes this file and nothing on the screen.
export interface AccountRepository {
  getOverview(): Promise<AccountOverview>;
  changePassword(request: ChangePasswordRequest): Promise<void>;
  endSession(id: string): Promise<void>;
  endOtherSessions(): Promise<void>;
}

let shared: AccountRepository | undefined;

// One repository for the whole screen, so the sample server keeps its state between visits.
export function getAccountRepository(): AccountRepository {
  shared ??= createMockAccountRepository();
  return shared;
}
