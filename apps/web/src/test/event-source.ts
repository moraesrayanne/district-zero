import { EventSource as NodeEventSource } from 'eventsource';

// jsdom has no EventSource. This one goes through fetch, which MSW intercepts. It resolves
// relative paths against the page like a browser does; the package accepts only absolute URLs.
class TestEventSource extends NodeEventSource {
  constructor(url: string | URL, init?: ConstructorParameters<typeof NodeEventSource>[1]) {
    super(new URL(url, window.location.href), init);
  }
}

export function installEventSource() {
  Object.defineProperty(globalThis, 'EventSource', {
    value: TestEventSource,
    configurable: true,
    writable: true,
  });
}
