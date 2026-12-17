import { describe, expect, it } from 'vitest';
import { readSampleLines } from '../../test-support/log-samples';
import { logLevelOf } from './level';

describe('logLevelOf', () => {
  it.each([
    ['[05-12-26 18:43:28.999] LOG  : General      f:0 st:1> text', 'stdout', 'info'],
    ['[05-12-26 18:43:28.999] WARN : Script       f:0 st:1 at X > text', 'stdout', 'warn'],
    ['[05-12-26 18:43:28.999] ERROR: General      f:0 st:1 at X > text', 'stdout', 'error'],
    ['LOG  : General      f:0 st:1> text', 'stdout', 'info'],
    ['WARNING: A restricted method in java.lang.System has been called', 'stderr', 'warn'],
    ['SEVERE: could not load the world', 'stdout', 'error'],
    ['SEVERE : could not load the world', 'stderr', 'error'],
    ['Redirecting stderr to something', 'stdout', 'info'],
    ['Exception in thread "main" java.lang.Error', 'stderr', 'warn'],
    ['', 'stdout', 'info'],
  ] as const)('%s on %s is %s', (text, stream, level) => {
    expect(logLevelOf(text, stream)).toBe(level);
  });

  it('does not take the word inside the text for the prefix', () => {
    expect(
      logLevelOf('[05-12-26 18:44:20.055] LOG  : General f:0 st:1> ERROR: template', 'stdout'),
    ).toBe('info');
    expect(logLevelOf('an ERROR: in the middle', 'stdout')).toBe('info');
    expect(logLevelOf('ERRORS: none', 'stdout')).toBe('info');
  });

  it('tells the three levels in the sample of the game', () => {
    const levels = new Set(
      readSampleLines('logs', '2026-12-05_18-43_DebugLog-server.txt').map((line) =>
        logLevelOf(line, 'stdout'),
      ),
    );
    expect([...levels].sort()).toEqual(['error', 'info', 'warn']);
  });
});
