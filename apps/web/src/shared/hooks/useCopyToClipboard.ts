import { useCallback, useEffect, useRef, useState } from 'react';

const COPIED_MS = 2500;

// Copies a text and says so for a moment. `copy` answers false when the browser refuses (no
// permission, or a page that is not served over HTTPS), so the caller can tell the person.
export function useCopyToClipboard() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  const copy = useCallback(async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return false;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
    return true;
  }, []);

  return { copied, copy };
}
