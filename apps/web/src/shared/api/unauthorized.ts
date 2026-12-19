// `expired` is true when the API said the session ended (SESSION_EXPIRED), not that it never began.
export interface UnauthorizedInfo {
  expired: boolean;
}

type Listener = (info: UnauthorizedInfo) => void;

const listeners = new Set<Listener>();

// Navigation (E2-04, E3-10) subscribes here to send the person to the login screen.
export function onUnauthorized(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyUnauthorized(info: UnauthorizedInfo = { expired: false }) {
  for (const listener of [...listeners]) listener(info);
}
