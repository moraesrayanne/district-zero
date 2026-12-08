import { describe, expect, it } from 'vitest';
import { parseOwnerFile, serializeOwnerFile } from './lock-file';

describe('serializeOwnerFile', () => {
  it('writes the dashboard fields, one key=value per line', () => {
    const text = serializeOwnerFile({
      owner: 'dashboard',
      token: 'abc123',
      purpose: 'start',
      acquiredAt: 1000,
      heartbeatAt: 1060,
    });

    expect(text).toBe(
      'owner=dashboard\ntoken=abc123\npurpose=start\nacquired_at=1000\nheartbeat_at=1060\n',
    );
  });

  it('writes only the owner and the time for the backup', () => {
    expect(serializeOwnerFile({ owner: 'backup', acquiredAt: 1000 })).toBe(
      'owner=backup\nacquired_at=1000\n',
    );
  });
});

describe('parseOwnerFile', () => {
  it('reads what serializeOwnerFile wrote', () => {
    const file = {
      owner: 'dashboard',
      token: 'abc123',
      purpose: 'stop',
      acquiredAt: 1000,
      heartbeatAt: 1060,
    } as const;

    expect(parseOwnerFile(serializeOwnerFile(file))).toEqual(file);
  });

  it('reads the file a bash script writes, with no token and no purpose', () => {
    expect(parseOwnerFile('owner=backup\nacquired_at=1767268800\n')).toEqual({
      owner: 'backup',
      acquiredAt: 1767268800,
    });
  });

  it('accepts Windows line endings and a missing final newline', () => {
    expect(parseOwnerFile('owner=backup\r\nacquired_at=5')).toEqual({
      owner: 'backup',
      acquiredAt: 5,
    });
  });

  it('ignores unknown keys and lines without a key', () => {
    expect(parseOwnerFile('# note\nowner=backup\nextra=1\n=x\nacquired_at=5\n')).toEqual({
      owner: 'backup',
      acquiredAt: 5,
    });
  });

  it.each([
    ['empty', ''],
    ['unknown owner', 'owner=someone\nacquired_at=5\n'],
    ['no owner', 'acquired_at=5\n'],
    ['no acquired_at', 'owner=backup\n'],
    ['acquired_at that is not a number', 'owner=backup\nacquired_at=yesterday\n'],
    ['negative acquired_at', 'owner=backup\nacquired_at=-5\n'],
    ['garbage', '\u0000\u0001 not a file'],
  ])('returns null for %s', (_name, text) => {
    expect(parseOwnerFile(text)).toBeNull();
  });

  it('drops a heartbeat that is not a number', () => {
    expect(parseOwnerFile('owner=dashboard\nacquired_at=5\nheartbeat_at=soon\n')).toEqual({
      owner: 'dashboard',
      acquiredAt: 5,
    });
  });
});
