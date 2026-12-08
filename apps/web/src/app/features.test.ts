import { afterEach, describe, expect, it, vi } from 'vitest';

import { isScreenOpen } from './features';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isScreenOpen', () => {
  it('is open while the sample screens are on (the test and development setting)', () => {
    expect(isScreenOpen('mods')).toBe(true);
    expect(isScreenOpen('world')).toBe(true);
  });

  it.each(['false', '', 'TRUE', '1'])('is closed when the switch is "%s"', (value) => {
    vi.stubEnv('VITE_SAMPLE_SCREENS', value);

    expect(isScreenOpen('mods')).toBe(false);
    expect(isScreenOpen('world')).toBe(false);
  });
});
