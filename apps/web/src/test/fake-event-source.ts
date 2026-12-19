// A hand-driven EventSource for the unit tests of the stream: nothing connects, the test decides
// when it opens, receives a message or fails.
const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

export class FakeEventSource extends EventTarget {
  static instances: FakeEventSource[] = [];

  static reset() {
    FakeEventSource.instances = [];
  }

  static get latest(): FakeEventSource {
    const latest = FakeEventSource.instances.at(-1);
    if (!latest) throw new Error('No FakeEventSource was created');
    return latest;
  }

  readyState = CONNECTING;

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
  }

  open() {
    this.readyState = OPEN;
    this.dispatchEvent(new Event('open'));
  }

  emit(type: string, data: string) {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }

  // The browser is retrying by itself (CONNECTING), or gave up (CLOSED).
  fail({ closed = false }: { closed?: boolean } = {}) {
    this.readyState = closed ? CLOSED : CONNECTING;
    this.dispatchEvent(new Event('error'));
  }

  close() {
    this.readyState = CLOSED;
  }
}
