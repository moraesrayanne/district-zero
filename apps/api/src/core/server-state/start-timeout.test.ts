import { describe, expect, it } from 'vitest';
import { startDeadline, startTimeoutMinutes } from './start-timeout';

const STARTED = new Date('2026-12-08T12:00:00.000Z');

describe('startDeadline', () => {
  it('is 10 minutes after the start when no download was seen', () => {
    expect(startDeadline({ attemptStartedAt: STARTED, sawDownload: false })).toEqual(
      new Date('2026-12-08T12:10:00.000Z'),
    );
  });

  it('is 30 minutes after the start, not after the download, when one was seen', () => {
    // A download that shows up at minute 9 moves the limit to minute 30 of the same attempt.
    expect(startDeadline({ attemptStartedAt: STARTED, sawDownload: true })).toEqual(
      new Date('2026-12-08T12:30:00.000Z'),
    );
  });

  it('tells the minutes the screen shows', () => {
    expect(startTimeoutMinutes(false)).toBe(10);
    expect(startTimeoutMinutes(true)).toBe(30);
  });
});
