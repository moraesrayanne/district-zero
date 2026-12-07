import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DESKTOP_MIN_WIDTH_PX } from './breakpoint';

describe('desktop breakpoint', () => {
  it('matches the md breakpoint of the theme', () => {
    const css = readFileSync(join(import.meta.dirname, 'theme.css'), 'utf8');
    const rem = /--breakpoint-md:\s*([\d.]+)rem;/.exec(css)?.[1];

    expect(Number(rem) * 16).toBe(DESKTOP_MIN_WIDTH_PX);
  });
});
