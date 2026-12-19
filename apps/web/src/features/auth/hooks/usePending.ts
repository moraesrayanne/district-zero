import { useCallback, useState } from 'react';

// Tells whether a request is in flight, and lets the error through to the caller.
export function usePending() {
  const [isPending, setPending] = useState(false);

  const run = useCallback(async (task: () => Promise<void>) => {
    setPending(true);
    try {
      await task();
    } finally {
      setPending(false);
    }
  }, []);

  return { isPending, run };
}
