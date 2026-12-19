import { type SelfCheckResult } from '@dz/shared';
import { AppError } from '../errors/app-error';

// What the modules that write files receive (E7-03 files, E5-05 backup lock). They call
// assertWritable() before touching the disk; nothing else decides whether writing is allowed.
export interface WriteGuard {
  status(): SelfCheckResult;
  // Throws WRITES_BLOCKED, with the reasons in details, when the startup self-check failed.
  assertWritable(): void;
}

export function createWriteGuard(result: SelfCheckResult): WriteGuard {
  return {
    status: () => result,
    assertWritable() {
      if (result.ok) return;
      throw new AppError('WRITES_BLOCKED', 'Writes are blocked: the startup self-check failed', {
        details: { failures: result.failures },
      });
    },
  };
}
