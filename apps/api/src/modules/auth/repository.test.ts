import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../platform/db/test-database';
import { UsernameTakenError } from './errors';
import { createUserRepository } from './repository';

const NOW = new Date('2026-03-04T05:06:07.000Z');

let database: TestDatabase;

beforeEach(() => {
  database = createTestDatabase();
});

afterEach(() => {
  database.cleanup();
});

const repository = () => createUserRepository(database.db);
const newUser = (username: string) => ({
  username,
  passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
  mustChangePassword: true,
  temporaryPasswordExpiresAt: null,
  now: NOW,
});

describe('user repository', () => {
  it('creates a user and finds it by name and by id', async () => {
    const created = await repository().create(newUser('ana'));

    expect(created).toMatchObject({
      id: 1,
      username: 'ana',
      mustChangePassword: true,
      role: 'admin',
    });
    expect(await repository().findByUsername('ana')).toEqual(created);
    expect(await repository().findById(1)).toEqual(created);
  });

  it('finds nothing for an unknown name or id', async () => {
    expect(await repository().findByUsername('ana')).toBeUndefined();
    expect(await repository().findById(7)).toBeUndefined();
  });

  it('reports a repeated name as UsernameTakenError', async () => {
    await repository().create(newUser('ana'));

    await expect(repository().create(newUser('ana'))).rejects.toBeInstanceOf(UsernameTakenError);
  });

  it('lets the database refuse a profile that is not known', () => {
    const insert = (role: string) =>
      database.client
        .prepare(
          `INSERT INTO users (username, password_hash, must_change_password, role,
                              password_changed_at, created_at, updated_at)
           VALUES ('bia', 'x', 0, ?, 1, 1, 1)`,
        )
        .run(role);

    expect(() => insert('root')).toThrow();
    expect(() => insert('Admin')).toThrow();
    expect(insert('operator').changes).toBe(1);
  });

  it('lets the database refuse a name that is not lowercase', async () => {
    await expect(repository().create(newUser('Ana'))).rejects.toThrow();
  });
});

describe('sessions table', () => {
  const insertSession = (userId: number, tokenHash: string) =>
    database.client
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, stage, created_at, last_used_at)
         VALUES (?, ?, 'totp_required', 1, 1)`,
      )
      .run(tokenHash, userId);

  it('belongs to a user, and the token hash is unique', async () => {
    await repository().create(newUser('ana'));

    insertSession(1, 'hash-1');

    expect(() => insertSession(1, 'hash-1')).toThrow(/UNIQUE/);
    expect(() => insertSession(99, 'hash-2')).toThrow(/FOREIGN KEY/);
  });
});
