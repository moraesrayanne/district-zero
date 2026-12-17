import { useCallback, useEffect, useRef, useState } from 'react';

import { createLogStream, type LogStream } from '../stream';
import type { LogConnection, LogLine } from '../types';

// The screen keeps the newest lines only: a log that runs for days must not fill the memory.
export const MAX_LINES = 1000;

const nextFrame = (task: () => void) =>
  typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(task)
    : (setTimeout(task, 16) as unknown as number);
const cancelFrame = (handle: number) =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(handle) : clearTimeout(handle);

export interface ServerLog {
  lines: LogLine[];
  connection: LogConnection;
  // null until the API says; false when the server is off and the lines are the last run's.
  serverRunning: boolean | null;
  // Opens the stream again, after the API refused it for too many open logs.
  retry: () => void;
}

// The lines of the log, from the stream that exists only while the screen is open (the live log is
// never in the query cache: it is not server state to keep, it is a window on a flow). The
// changes are grouped per frame, so an update of SteamCMD that writes hundreds of lines a second
// does not render hundreds of times.
export function useServerLog(): ServerLog {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [connection, setConnection] = useState<LogConnection>('connecting');
  const [serverRunning, setServerRunning] = useState<boolean | null>(null);
  const stream = useRef<LogStream | null>(null);

  useEffect(() => {
    let key = 0;
    // A new connection sends the last lines again: the first one replaces what was kept.
    let replace = false;
    let pending: LogLine[] = [];
    let frame: number | null = null;

    const flush = () => {
      frame = null;
      const batch = pending;
      pending = [];
      if (batch.length === 0) return;
      const replacing = replace;
      replace = false;
      setLines((current) => [...(replacing ? [] : current), ...batch].slice(-MAX_LINES));
    };

    const opened = createLogStream({
      onOpen: () => {
        replace = true;
      },
      onLine: ({ at, level, text }) => {
        key += 1;
        pending.push({ key, at, level, text });
        frame ??= nextFrame(flush);
      },
      onRunning: setServerRunning,
      onConnection: setConnection,
    });
    stream.current = opened;

    return () => {
      opened.close();
      stream.current = null;
      if (frame !== null) cancelFrame(frame);
    };
  }, []);

  const retry = useCallback(() => {
    stream.current?.reconnect();
  }, []);

  return { lines, connection, serverRunning, retry };
}
