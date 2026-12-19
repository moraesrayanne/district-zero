import { describe, expect, it } from 'vitest';
import { AppError } from '../errors/app-error';
import { createWriteGuard } from './write-guard';

describe('createWriteGuard', () => {
  it('lets writes through when the self-check passed', () => {
    const guard = createWriteGuard({ ok: true });

    expect(guard.status()).toEqual({ ok: true });
    expect(() => guard.assertWritable()).not.toThrow();
  });

  it('refuses writes with the reasons when the self-check failed', () => {
    const failures = [
      { dir: 'server', reason: 'NOT_WRITABLE' },
      { dir: 'logs', reason: 'MISSING_DIR' },
    ] as const;
    const guard = createWriteGuard({ ok: false, failures: [...failures] });

    expect(guard.status()).toEqual({ ok: false, failures });
    expect(() => guard.assertWritable()).toThrow(AppError);
    try {
      guard.assertWritable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'WRITES_BLOCKED', details: { failures } });
    }
  });
});
