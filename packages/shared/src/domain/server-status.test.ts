import { describe, expect, it } from 'vitest';

import {
  OPERATION_KINDS,
  SERVER_STATUSES,
  START_STEPS,
  STATE_TONES,
  statusTone,
} from './server-status';

describe('the server state vocabulary', () => {
  it('lists the statuses, steps and tones of the Specs once each', () => {
    expect(SERVER_STATUSES).toEqual([
      'off',
      'updating',
      'starting',
      'on',
      'stopping',
      'failed',
      'problem',
      'offline',
    ]);
    expect(START_STEPS).toEqual(['init', 'update', 'loadWorld', 'ready']);
    expect(STATE_TONES).toEqual(['off', 'updating', 'transition', 'on', 'fault']);
  });

  it('gives every status a tone, and only the tones that exist', () => {
    expect(Object.keys(statusTone).sort()).toEqual([...SERVER_STATUSES].sort());
    for (const tone of Object.values(statusTone)) expect(STATE_TONES).toContain(tone);
  });

  it('groups the statuses as the Specs does', () => {
    expect(statusTone.offline).toBe('off');
    expect(statusTone.starting).toBe('transition');
    expect(statusTone.stopping).toBe('transition');
    expect(statusTone.failed).toBe('fault');
    expect(statusTone.problem).toBe('fault');
  });
});

describe('the operation kinds', () => {
  it('lists the kinds of the executor once each', () => {
    expect(OPERATION_KINDS).toEqual(['start', 'stop', 'restart', 'recover', 'write']);
  });
});
