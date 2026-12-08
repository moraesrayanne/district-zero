import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeClock, type FakeClock } from '../../platform/clock';
import { createSecretCipher } from '../../platform/crypto';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { EventBus } from '../../platform/events';
import { createCapturedLogger } from '../../platform/logger';
import { createActivity } from '../activity';
import { SecretDecryptionError, UserNotFoundError } from './errors';
import { type PasswordHasher } from './ports';
import { createUserRepository } from './repository';
import { PENDING_TOTP_TTL_MS, createAuthService, type AuthService } from './service';
import { base32Decode, base32Encode, generateTotp, timeStep } from './totp';

const KEY = Buffer.alloc(32, 7).toString('base64');
const OTHER_KEY = Buffer.alloc(32, 9).toString('base64');
const TOTP_BYTES = Buffer.from(Array.from({ length: 20 }, (_, i) => (i * 13 + 5) % 256));
const SECRET_TEXT = base32Encode(TOTP_BYTES);

// The password hash plays no part here.
const hasher: PasswordHasher = {
  hash: () => Promise.resolve('$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA'),
  verify: () => Promise.resolve(false),
  needsRehash: () => false,
};

let database: TestDatabase;
let clock: FakeClock;
let auth: AuthService;
let userId: number;

function buildAuth(key: string) {
  const logger = createCapturedLogger({ env: 'test', logLevel: 'trace' }).logger;
  return createAuthService({
    repository: createUserRepository(database.db),
    hasher,
    cipher: createSecretCipher(key),
    clock,
    activity: createActivity(database.db, { clock, events: new EventBus(), logger }),
    generateTotpSecret: () => TOTP_BYTES,
  });
}

beforeEach(async () => {
  database = createTestDatabase();
  clock = createFakeClock(new Date('2026-03-04T12:00:10.000Z'));
  auth = buildAuth(KEY);
  const user = await createUserRepository(database.db).create({
    username: 'ana',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    mustChangePassword: false,
    temporaryPasswordExpiresAt: null,
    now: clock.now(),
  });
  userId = user.id;
});

afterEach(() => {
  database.cleanup();
});

const row = () =>
  database.client.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<
    string,
    unknown
  >;

// What the authenticator app shows, `offset` steps from now.
const code = (offset = 0) => generateTotp(TOTP_BYTES, timeStep(clock.now()) + offset);

// Puts the secret in the confirmed column, as the first access will do.
function confirmSecret(lastStep: number | null = null) {
  database.client
    .prepare('UPDATE users SET totp_secret = ?, totp_last_step = ? WHERE id = ?')
    .run(createSecretCipher(KEY).encrypt(SECRET_TEXT), lastStep, userId);
}

describe('startTotpEnrollment', () => {
  it('returns the secret in Base32 and a URI with the account', async () => {
    const enrollment = await auth.startTotpEnrollment(userId);

    expect(enrollment.secret).toBe(SECRET_TEXT);
    expect(base32Decode(enrollment.secret)).toEqual(TOTP_BYTES);
    expect(enrollment.otpauthUri).toBe(
      `otpauth://totp/District%20Zero:ana?secret=${SECRET_TEXT}&issuer=District%20Zero` +
        '&algorithm=SHA1&digits=6&period=30',
    );
  });

  it('stores the secret encrypted, with an expiry, and nothing in the confirmed column', async () => {
    await auth.startTotpEnrollment(userId);

    const stored = row().totp_pending_secret as string;
    expect(stored).toMatch(/^v1\./);
    expect(stored).not.toContain(SECRET_TEXT);
    expect(createSecretCipher(KEY).decrypt(stored)).toBe(SECRET_TEXT);
    expect(row().totp_pending_expires_at).toBe(clock.now().getTime() + PENDING_TOTP_TTL_MS);
    expect(row().totp_secret).toBeNull();
  });

  it('leaves no trace of the secret in the database files or in the activity', async () => {
    const enrollment = await auth.startTotpEnrollment(userId);
    await auth.verifyTotpCode(userId, code(), 'pending');

    const files = [database.file, `${database.file}-wal`].filter((file) => existsSync(file));
    for (const file of files) {
      expect(readFileSync(file).includes(enrollment.secret)).toBe(false);
    }
    const activity = JSON.stringify(database.client.prepare('SELECT * FROM activity').all());
    expect(activity).not.toContain(enrollment.secret);
    expect(activity).not.toContain(code());
  });

  it('replaces an earlier pending secret', async () => {
    await auth.startTotpEnrollment(userId);
    const first = row().totp_pending_secret;
    await auth.startTotpEnrollment(userId);

    expect(row().totp_pending_secret).not.toBe(first);
  });

  it('fails for an unknown user', async () => {
    await expect(auth.startTotpEnrollment(999)).rejects.toBeInstanceOf(UserNotFoundError);
  });
});

describe('verifyTotpCode against the pending secret', () => {
  it('accepts the current code once', async () => {
    await auth.startTotpEnrollment(userId);

    expect(await auth.verifyTotpCode(userId, code(), 'pending')).toBe('valid');
    expect(await auth.verifyTotpCode(userId, code(), 'pending')).toBe('invalid');
  });

  it('refuses a wrong code and does not spend a step', async () => {
    await auth.startTotpEnrollment(userId);
    const wrong = code() === '000000' ? '000001' : '000000';

    expect(await auth.verifyTotpCode(userId, wrong, 'pending')).toBe('invalid');
    expect(row().totp_last_step).toBeNull();
  });

  it('has nothing to check before the enrollment starts', async () => {
    expect(await auth.verifyTotpCode(userId, code(), 'pending')).toBe('no_secret');
  });

  it('has nothing to check once the pending secret expired', async () => {
    await auth.startTotpEnrollment(userId);
    clock.advance(PENDING_TOTP_TTL_MS + 1);

    expect(await auth.verifyTotpCode(userId, code(), 'pending')).toBe('no_secret');
  });

  it('does not accept the pending secret as the confirmed one', async () => {
    await auth.startTotpEnrollment(userId);

    expect(await auth.verifyTotpCode(userId, code(), 'confirmed')).toBe('no_secret');
  });
});

describe('verifyTotpCode against the confirmed secret', () => {
  it('accepts the current code', async () => {
    confirmSecret();

    expect(await auth.verifyTotpCode(userId, code(), 'confirmed')).toBe('valid');
    expect(row().totp_last_step).toBe(timeStep(clock.now()));
  });

  it('sends an account without a secret to the first access', async () => {
    expect(await auth.verifyTotpCode(userId, code(), 'confirmed')).toBe('no_secret');
  });

  it('refuses the same code again inside the window', async () => {
    confirmSecret();

    expect(await auth.verifyTotpCode(userId, code(), 'confirmed')).toBe('valid');
    expect(await auth.verifyTotpCode(userId, code(), 'confirmed')).toBe('invalid');
    clock.advance(30_000);
    expect(await auth.verifyTotpCode(userId, code(-1), 'confirmed')).toBe('invalid');
  });

  it('accepts a newer step after an older one was used', async () => {
    confirmSecret();

    expect(await auth.verifyTotpCode(userId, code(-1), 'confirmed')).toBe('valid');
    expect(await auth.verifyTotpCode(userId, code(0), 'confirmed')).toBe('valid');
    expect(await auth.verifyTotpCode(userId, code(1), 'confirmed')).toBe('valid');
    expect(await auth.verifyTotpCode(userId, code(-1), 'confirmed')).toBe('invalid');
  });

  it.each([
    [-2, 'invalid'],
    [-1, 'valid'],
    [0, 'valid'],
    [1, 'valid'],
    [2, 'invalid'],
  ] as const)('the code %i steps from now is %s', async (offset, expected) => {
    confirmSecret();

    expect(await auth.verifyTotpCode(userId, code(offset), 'confirmed')).toBe(expected);
  });

  it('follows the clock: a code stops working 90 seconds later', async () => {
    confirmSecret();
    const old = code();

    clock.advance(90_000);

    expect(await auth.verifyTotpCode(userId, old, 'confirmed')).toBe('invalid');
  });

  it('lets only one of two simultaneous requests with the same code win', async () => {
    confirmSecret();

    const results = await Promise.all([
      auth.verifyTotpCode(userId, code(), 'confirmed'),
      auth.verifyTotpCode(userId, code(), 'confirmed'),
    ]);

    expect(results.toSorted()).toEqual(['invalid', 'valid']);
  });

  it('lets only one of several writers spend the same step', async () => {
    confirmSecret();
    const repository = createUserRepository(database.db);
    const step = timeStep(clock.now());

    const results = await Promise.all([
      repository.acceptTotpStep(userId, step),
      repository.acceptTotpStep(userId, step),
      repository.acceptTotpStep(userId, step - 1),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(row().totp_last_step).toBe(step);
  });

  it('fails clearly under another key and spends nothing', async () => {
    confirmSecret();

    await expect(buildAuth(OTHER_KEY).verifyTotpCode(userId, code(), 'confirmed')).rejects.toThrow(
      SecretDecryptionError,
    );
    expect(row().totp_last_step).toBeNull();
  });

  it('fails for an unknown user', async () => {
    await expect(auth.verifyTotpCode(999, code(), 'confirmed')).rejects.toBeInstanceOf(
      UserNotFoundError,
    );
  });
});
