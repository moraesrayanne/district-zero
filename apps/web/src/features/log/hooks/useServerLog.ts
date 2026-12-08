import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { logKeys } from '../keys';
import { getLogRepository } from '../repository';
import type { LogLine } from '../types';

// The screen keeps the newest lines only: a log that runs for days must not fill the memory.
const MAX_LIVE_LINES = 1000;

// The lines of the log: the ones already written, then the ones that arrive while the screen is
// open. The first read lives in the query cache, like every other server state (ADR-0007); the
// live ones belong to the screen and start over every time it opens.
export function useServerLog() {
  const initial = useQuery({
    queryKey: logKeys.lines(),
    queryFn: () => getLogRepository().readLines(),
    staleTime: Infinity,
    gcTime: 0,
  });
  const [live, setLive] = useState<LogLine[]>([]);

  useEffect(
    () =>
      getLogRepository().subscribe((line) => {
        setLive((current) => [...current, line].slice(-MAX_LIVE_LINES));
      }),
    [],
  );

  const lines = initial.data ? [...initial.data, ...live] : undefined;
  return { lines, isError: initial.isError, refetch: initial.refetch };
}
