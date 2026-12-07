type Listener = () => void;

const listeners = new Set<Listener>();

// Navigation (E2-04, E3-10) subscribes here to send the person to the login screen.
export function onUnauthorized(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyUnauthorized() {
  for (const listener of [...listeners]) listener();
}
