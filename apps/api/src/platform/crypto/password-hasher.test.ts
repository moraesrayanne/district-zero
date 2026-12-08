import { argon2Sync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPasswordHasher } from './password-hasher';

const PHC_PREFIX = '$argon2id$v=19$m=19456,t=2,p=1$';
// Real argon2 costs seconds when the whole suite shares the CPU, so the heavy tests get more time.
const HEAVY_TEST_TIMEOUT = 30_000;
// Low cost only where the test is about something else than the real parameters.
const CHEAP = { params: { memory: 64, passes: 1, parallelism: 1 } };

describe('hash and verify', () => {
  const hasher = createPasswordHasher();

  it('accepts the right password and refuses a wrong one', async () => {
    const hash = await hasher.hash('a sample password for tests');

    expect(await hasher.verify(hash, 'a sample password for tests')).toBe(true);
    expect(await hasher.verify(hash, 'a sample password for test')).toBe(false);
    expect(await hasher.verify(hash, '')).toBe(false);
  });

  it('writes a PHC string with the OWASP parameters', async () => {
    const hash = await hasher.hash('a sample password for tests');

    expect(hash.startsWith(PHC_PREFIX)).toBe(true);
    expect(hash).toMatch(
      /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    );
  });

  it(
    'uses a new salt each time, so the same password never gives the same hash',
    async () => {
      const [first, second] = await Promise.all([hasher.hash('same'), hasher.hash('same')]);

      expect(first).not.toBe(second);
      expect(await hasher.verify(first, 'same')).toBe(true);
      expect(await hasher.verify(second, 'same')).toBe(true);
    },
    HEAVY_TEST_TIMEOUT,
  );

  it('refuses a text that is not a hash of ours, without throwing', async () => {
    for (const text of [
      '',
      'plain text',
      '$argon2i$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$c29tZWhhc2g',
      '$argon2id$v=16$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$c29tZWhhc2g',
    ]) {
      expect(await hasher.verify(text, 'x')).toBe(false);
    }
  });

  it(
    'checks the hash of another implementation (argon2-cffi documentation)',
    async () => {
      const reference =
        '$argon2id$v=19$m=65536,t=3,p=4$MIIRqgvgQbgj220jfp0MPA$YfwJSVjtjSU0zzV/P3S9nnQ/USre2wvJMjfCIjrTQbg';

      expect(await hasher.verify(reference, 'correct horse battery staple')).toBe(true);
      expect(await hasher.verify(reference, 'correct horse battery stapler')).toBe(false);
    },
    HEAVY_TEST_TIMEOUT,
  );

  it('verifies with the parameters written in the hash, not the current ones', async () => {
    const old = await createPasswordHasher(CHEAP).hash('old password');

    expect(await hasher.verify(old, 'old password')).toBe(true);
  });
});

describe('needsRehash', () => {
  const hasher = createPasswordHasher();

  it('is false for a hash made with the current parameters', async () => {
    expect(hasher.needsRehash(await hasher.hash('x'))).toBe(false);
  });

  it('is true for a hash with less memory, fewer passes or another parallelism', () => {
    const tail = '$c29tZXNhbHRzb21lc2FsdA$c29tZWhhc2g';
    expect(hasher.needsRehash(`$argon2id$v=19$m=12288,t=2,p=1${tail}`)).toBe(true);
    expect(hasher.needsRehash(`$argon2id$v=19$m=19456,t=1,p=1${tail}`)).toBe(true);
    expect(hasher.needsRehash(`$argon2id$v=19$m=19456,t=2,p=2${tail}`)).toBe(true);
  });

  it('is true for a hash that is not a valid argon2id one', () => {
    expect(hasher.needsRehash('plain text')).toBe(true);
  });

  it('follows the parameters it was created with', async () => {
    const cheap = await createPasswordHasher(CHEAP).hash('x');

    expect(hasher.needsRehash(cheap)).toBe(true);
    expect(createPasswordHasher(CHEAP).needsRehash(cheap)).toBe(false);
  });
});

describe('concurrency', () => {
  it('never runs more than the limit of computations at the same time', async () => {
    // The limiter is observable through the thread pool only indirectly, so the test watches the
    // order: with a limit of 1 the second hash cannot finish before the first one.
    const hasher = createPasswordHasher({ ...CHEAP, maxConcurrent: 1 });
    const finished: string[] = [];

    await Promise.all(
      ['first', 'second', 'third'].map(async (name) => {
        await hasher.hash(name);
        finished.push(name);
      }),
    );

    expect(finished).toEqual(['first', 'second', 'third']);
  });

  it('keeps working after a computation fails', async () => {
    const hasher = createPasswordHasher({ ...CHEAP, maxConcurrent: 1 });
    // A stored hash with a salt that is too short for argon2 makes the computation throw.
    const broken = '$argon2id$v=19$m=64,t=1,p=1$YQ$c29tZWhhc2hzb21laGFzaA';

    await expect(hasher.verify(broken, 'x')).rejects.toThrow();

    expect(await hasher.verify(await hasher.hash('after'), 'after')).toBe(true);
  });

  it('matches the argon2id of node:crypto for the same inputs', async () => {
    const hasher = createPasswordHasher(CHEAP);
    const hash = await hasher.hash('direct');
    const [, , , , salt, key] = hash.split('$');
    const expected = argon2Sync('argon2id', {
      message: 'direct',
      nonce: Buffer.from(salt ?? '', 'base64'),
      memory: 64,
      passes: 1,
      parallelism: 1,
      tagLength: 32,
    });

    expect(key).toBe(expected.toString('base64').replace(/=+$/, ''));
  });
});
