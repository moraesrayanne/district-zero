import type { AccountRepository } from '../repository';
import type { AccountOverview, ChangePasswordRequest } from '../types';

import { sampleOverview } from './data';

const LATENCY_MS = 120;

// The sample server of the Conta screen: the sessions live in memory, and the password is only
// checked for being filled in.
export class MockAccountRepository implements AccountRepository {
  private overview: AccountOverview = sampleOverview();
  private gate: Promise<void> | null = null;
  private releaseGate: (() => void) | null = null;

  getOverview(): Promise<AccountOverview> {
    return this.settle(() => ({ ...this.overview, sessions: [...this.overview.sessions] }));
  }

  changePassword({ currentPassword, newPassword }: ChangePasswordRequest): Promise<void> {
    return this.settle(() => {
      if (!currentPassword || !newPassword) throw new Error('Both passwords are required');
    });
  }

  endSession(id: string): Promise<void> {
    return this.settle(() => {
      this.overview.sessions = this.overview.sessions.filter(
        (session) => session.current || session.id !== id,
      );
    });
  }

  endOtherSessions(): Promise<void> {
    return this.settle(() => {
      this.overview.sessions = this.overview.sessions.filter((session) => session.current);
    });
  }

  // Development tools: not part of the repository contract.

  // Makes the next reads wait, so the skeleton of the loading state can be seen.
  hold() {
    this.gate = new Promise((resolve) => {
      this.releaseGate = resolve;
    });
  }

  release() {
    this.releaseGate?.();
    this.gate = null;
    this.releaseGate = null;
  }

  reset() {
    this.release();
    this.overview = sampleOverview();
  }

  private async settle<T>(read: () => T): Promise<T> {
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    await this.gate;
    return read();
  }
}

export function createMockAccountRepository(): MockAccountRepository {
  return new MockAccountRepository();
}
