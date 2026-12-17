import { useEffect, useState } from 'react';

// The current instant (ms), renewed every `intervalMs`: one timer for the component that asks,
// cleared when it leaves.
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}
