import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';
import * as axeMatchers from 'vitest-axe/matchers';

expect.extend(axeMatchers);

// vitest-axe still augments the old `Vi` namespace, which Vitest 5 no longer reads.
interface AxeMatchers {
  toHaveNoViolations(): void;
}

declare module 'vitest' {
  /* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/no-empty-object-type */
  interface Assertion<R, T> extends AxeMatchers {}
  interface AsymmetricMatchersContaining extends AxeMatchers {}
}

// jsdom does not implement it, and the router calls it after each navigation.
window.scrollTo = () => undefined;

afterEach(cleanup);
