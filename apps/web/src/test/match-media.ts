import { act } from '@testing-library/react';

interface Entry {
  query: string;
  listeners: Set<() => void>;
}

function matches(query: string, width: number): boolean {
  const max = /\(max-width:\s*(\d+)px\)/.exec(query)?.[1];
  if (max !== undefined) return width <= Number(max);
  const min = /\(min-width:\s*(\d+)px\)/.exec(query)?.[1];
  if (min !== undefined) return width >= Number(min);
  return false;
}

let width = 1280;
const entries = new Set<Entry>();

function matchMedia(query: string) {
  const entry: Entry = { query, listeners: new Set() };
  entries.add(entry);
  return {
    media: query,
    get matches() {
      return matches(query, width);
    },
    addEventListener: (_type: string, listener: () => void) => entry.listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => entry.listeners.delete(listener),
  };
}

export function installMatchMedia(initialWidth: number) {
  width = initialWidth;
  entries.clear();
  Object.defineProperty(window, 'matchMedia', {
    value: matchMedia,
    configurable: true,
    writable: true,
  });
}

// Simulates the window changing size (a phone being rotated, for example).
export function setViewportWidth(next: number) {
  width = next;
  act(() => {
    for (const entry of entries) for (const listener of entry.listeners) listener();
  });
}
