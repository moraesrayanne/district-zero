import { describe, expect, it } from 'vitest';
import { Author } from './author';

describe('Author', () => {
  it('accepts a user with id and name', () => {
    const author = { kind: 'user', id: 3, name: 'Alice' };

    expect(Author.parse(author)).toEqual(author);
  });

  it('accepts the system', () => {
    expect(Author.parse({ kind: 'system' })).toEqual({ kind: 'system' });
  });

  it.each([
    ['an unknown kind', { kind: 'bot' }],
    ['a user without a name', { kind: 'user', id: 3 }],
    ['a user without an id', { kind: 'user', name: 'Alice' }],
    ['a user with an id that is not a positive integer', { kind: 'user', id: 0, name: 'Alice' }],
    ['a user with an empty name', { kind: 'user', id: 3, name: '' }],
    ['the system with extra fields', { kind: 'system', id: 3 }],
    ['a string', 'system'],
    ['null', null],
  ])('rejects %s', (_name, author) => {
    expect(Author.safeParse(author).success).toBe(false);
  });
});
