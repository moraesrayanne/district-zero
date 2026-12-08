import { afterEach, describe, expect, it, vi } from 'vitest';

import { isScreenOpen, type GatedScreen } from './features';

const SCREENS: GatedScreen[] = ['mods', 'world', 'activity', 'account', 'backups', 'log'];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isScreenOpen', () => {
  it('is open while the sample screens are on (the test and development setting)', () => {
    expect(SCREENS.map((screen) => isScreenOpen(screen))).toEqual(SCREENS.map(() => true));
  });

  it.each(['false', '', 'TRUE', '1'])('is closed when the switch is "%s"', (value) => {
    vi.stubEnv('VITE_SAMPLE_SCREENS', value);

    expect(SCREENS.map((screen) => isScreenOpen(screen))).toEqual(SCREENS.map(() => false));
  });
});
