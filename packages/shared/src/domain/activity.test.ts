import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ACTIONS,
  ACTIVITY_DETAILS_MAX_BYTES,
  ActivityAction,
  ActivityDetails,
} from './activity';

describe('ActivityAction', () => {
  it('lists each action once, in the <area>.<action> format', () => {
    expect(new Set(ACTIVITY_ACTIONS).size).toBe(ACTIVITY_ACTIONS.length);
    for (const action of ACTIVITY_ACTIONS) expect(action).toMatch(/^[a-z]+\.[a-z_]+$/);
  });

  it('has the action of the file edited outside the dashboard', () => {
    expect(ActivityAction.safeParse('changes.outside_edit').success).toBe(true);
  });

  it('accepts a known action and rejects the rest', () => {
    expect(ActivityAction.safeParse('auth.login').success).toBe(true);
    expect(ActivityAction.safeParse('auth.unknown').success).toBe(false);
  });
});

describe('ActivityDetails', () => {
  it('accepts a small JSON object, nested or empty', () => {
    expect(ActivityDetails.safeParse({}).success).toBe(true);
    expect(
      ActivityDetails.safeParse({ source: 'cli', mods: ['a', 'b'], n: { x: 1 } }).success,
    ).toBe(true);
  });

  it.each([
    ['an array', ['a']],
    ['a string', 'text'],
    ['null', null],
    ['a value that is not JSON', { when: new Date() }],
    ['an undefined value', { a: undefined }],
  ])('rejects %s', (_name, details) => {
    expect(ActivityDetails.safeParse(details).success).toBe(false);
  });

  it('accepts exactly the limit and rejects one byte more', () => {
    const overhead = JSON.stringify({ text: '' }).length;
    const atLimit = { text: 'a'.repeat(ACTIVITY_DETAILS_MAX_BYTES - overhead) };

    expect(ActivityDetails.safeParse(atLimit).success).toBe(true);
    expect(ActivityDetails.safeParse({ text: `${atLimit.text}a` }).success).toBe(false);
  });

  it('counts bytes, not characters', () => {
    const overhead = JSON.stringify({ text: '' }).length;
    const characters = (ACTIVITY_DETAILS_MAX_BYTES - overhead) / 2 + 1;

    expect(ActivityDetails.safeParse({ text: 'é'.repeat(characters) }).success).toBe(false);
  });
});
