import '@testing-library/jest-dom/vitest';

import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import * as axeMatchers from 'vitest-axe/matchers';

import { installEventSource } from './event-source';
import { installMatchMedia } from './match-media';
import { accountState } from './msw/handlers/account';
import { alertsState } from './msw/handlers/alerts';
import { autoShutdownState } from './msw/handlers/auto-shutdown';
import { backupsState } from './msw/handlers/backups';
import { authState } from './msw/handlers/auth';
import { changesState } from './msw/handlers/changes';
import { modsState } from './msw/handlers/mods';
import { worldState } from './msw/handlers/world';
import { assertNoUnhandledRequests, server, startServer } from './msw/server';

// The pre-commit hook runs every workspace's tests at once, and lazy screens load slowly then.
configure({ asyncUtilTimeout: 5000 });

expect.extend(axeMatchers);

// The screens load lazily (a dynamic import jsdom has to transform on first use), which can take
// more than the default second when the whole suite runs at once.
configure({ asyncUtilTimeout: 4000 });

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

// jsdom lacks what Radix (Select, Tooltip, Popper) uses to position and scroll its content.
class ResizeObserverStub {
  observe = () => undefined;
  unobserve = () => undefined;
  disconnect = () => undefined;
}
function addIfMissing(target: object, name: string, value: unknown) {
  if (name in target) return;
  Object.defineProperty(target, name, { value, configurable: true, writable: true });
}

addIfMissing(window, 'ResizeObserver', ResizeObserverStub);
addIfMissing(Element.prototype, 'hasPointerCapture', () => false);
addIfMissing(Element.prototype, 'setPointerCapture', () => undefined);
addIfMissing(Element.prototype, 'releasePointerCapture', () => undefined);
addIfMissing(Element.prototype, 'scrollIntoView', () => undefined);
addIfMissing(document, 'elementFromPoint', () => null);

// jsdom has no matchMedia. Every test starts on a computer-sized screen.
beforeEach(() => {
  installMatchMedia(1280);
});

installEventSource();

beforeAll(startServer);

afterEach(() => {
  cleanup();
  server.resetHandlers();
  authState.reset();
  accountState.reset();
  changesState.reset();
  alertsState.reset();
  autoShutdownState.reset();
  backupsState.reset();
  modsState.reset();
  worldState.reset();
  assertNoUnhandledRequests();
});

afterAll(() => {
  server.close();
});
