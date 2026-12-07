import * as shared from '@dz/shared';
import { describe, expect, it } from 'vitest';

import * as controller from './index';
import {
  CONTROLLER_ERROR_STATUS,
  CONTROLLER_ROUTES,
  CONTROLLER_TIMEOUTS_MS,
  ContainerState,
  ContainerStats,
  ControllerError,
  ControllerErrorCode,
  LOG_LINE_MAX_LENGTH,
  LogLine,
  LogsQuery,
  PowerResult,
  STOP_GRACE_SECONDS,
} from './index';

const runningState = {
  status: 'running',
  running: true,
  startedAt: '2026-12-01T10:00:00.000Z',
  finishedAt: null,
  exitCode: null,
  oomKilled: false,
  restartCount: 0,
  observedAt: '2026-12-07T12:00:00.000Z',
};

const neverStartedState = {
  status: 'created',
  running: false,
  startedAt: null,
  finishedAt: null,
  exitCode: null,
  oomKilled: false,
  restartCount: 0,
  observedAt: '2026-12-07T12:00:00.000Z',
};

const stats = {
  observedAt: '2026-12-07T12:00:00.000Z',
  cpuPercent: 142.5,
  onlineCpus: 2,
  memoryBytes: 3_221_225_472,
  memoryLimitBytes: 6_442_450_944,
  networkRxBytes: 1024,
  networkTxBytes: 2048,
};

describe('CONTROLLER_ROUTES', () => {
  it('lists the seven operations of the contract', () => {
    expect(Object.values(CONTROLLER_ROUTES).map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /health',
      'GET /state',
      'GET /stats',
      'POST /start',
      'POST /stop',
      'POST /restart',
      'GET /logs',
    ]);
  });
});

describe('ContainerState', () => {
  it('accepts a running container', () => {
    expect(ContainerState.parse(runningState)).toEqual(runningState);
  });

  it('accepts a container that never ran', () => {
    expect(ContainerState.parse(neverStartedState).startedAt).toBeNull();
  });

  it('rejects an unknown status', () => {
    expect(ContainerState.safeParse({ ...runningState, status: 'unknown' }).success).toBe(false);
  });

  it('rejects an extra field', () => {
    expect(ContainerState.safeParse({ ...runningState, env: ['PASSWORD=x'] }).success).toBe(false);
  });

  it.each(['2026-12-01', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00.000-03:00'])(
    'rejects the date %s that is not UTC with milliseconds',
    (startedAt) => {
      expect(ContainerState.safeParse({ ...runningState, startedAt }).success).toBe(false);
    },
  );

  it('rejects a negative restart count', () => {
    expect(ContainerState.safeParse({ ...runningState, restartCount: -1 }).success).toBe(false);
  });
});

describe('ContainerStats', () => {
  it('accepts a sample, including a CPU above 100 percent', () => {
    expect(ContainerStats.parse(stats)).toEqual(stats);
  });

  it.each(['cpuPercent', 'memoryBytes', 'memoryLimitBytes', 'networkRxBytes', 'networkTxBytes'])(
    'rejects a negative %s',
    (field) => {
      expect(ContainerStats.safeParse({ ...stats, [field]: -1 }).success).toBe(false);
    },
  );

  it('rejects zero online CPUs', () => {
    expect(ContainerStats.safeParse({ ...stats, onlineCpus: 0 }).success).toBe(false);
  });

  it('rejects an extra field', () => {
    expect(ContainerStats.safeParse({ ...stats, pids: 3 }).success).toBe(false);
  });
});

describe('PowerResult', () => {
  it('accepts changed true and false', () => {
    expect(PowerResult.safeParse({ changed: true }).success).toBe(true);
    expect(PowerResult.safeParse({ changed: false }).success).toBe(true);
  });

  it.each([{}, { changed: 'yes' }, { changed: true, container: 'x' }])('rejects %j', (value) => {
    expect(PowerResult.safeParse(value).success).toBe(false);
  });
});

describe('LogsQuery', () => {
  const parse = (queryString: string) =>
    LogsQuery.safeParse(Object.fromEntries(new URLSearchParams(queryString)));

  it('converts the text values of a query string', () => {
    expect(parse('tail=50&follow=true')).toMatchObject({
      success: true,
      data: { tail: 50, follow: true },
    });
  });

  it('applies the defaults', () => {
    expect(parse('')).toMatchObject({
      success: true,
      data: { tail: 200, follow: false },
    });
  });

  it('accepts since as an ISO date', () => {
    expect(parse('since=2026-12-07T12:00:00.000Z').success).toBe(true);
  });

  it.each(['tail=0', 'tail=5001', 'tail=1.5', 'tail=abc', 'since=yesterday', 'follow=maybe'])(
    'rejects %s',
    (queryString) => {
      expect(parse(queryString).success).toBe(false);
    },
  );

  it('accepts the limits 1 and 5000', () => {
    expect(parse('tail=1').success).toBe(true);
    expect(parse('tail=5000').success).toBe(true);
  });

  it('rejects an unknown parameter', () => {
    expect(parse('container=other').success).toBe(false);
  });
});

describe('LogLine', () => {
  const line = { stream: 'stdout', at: '2026-12-07T12:00:00.000Z', text: 'Server started' };

  it.each(['stdout', 'stderr'])('accepts the stream %s', (stream) => {
    expect(LogLine.safeParse({ ...line, stream }).success).toBe(true);
  });

  it('rejects any other stream', () => {
    expect(LogLine.safeParse({ ...line, stream: 'stdin' }).success).toBe(false);
  });

  it('accepts text up to the limit and rejects above it', () => {
    expect(LogLine.safeParse({ ...line, text: 'a'.repeat(LOG_LINE_MAX_LENGTH) }).success).toBe(
      true,
    );
    expect(LogLine.safeParse({ ...line, text: 'a'.repeat(LOG_LINE_MAX_LENGTH + 1) }).success).toBe(
      false,
    );
  });

  it('round-trips as one NDJSON line', () => {
    expect(LogLine.parse(JSON.parse(JSON.stringify(line)))).toEqual(line);
  });
});

describe('ControllerError', () => {
  it('gives every error code an HTTP status in the 4xx or 5xx range', () => {
    for (const code of ControllerErrorCode.options) {
      expect(CONTROLLER_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(CONTROLLER_ERROR_STATUS[code]).toBeLessThan(600);
    }
    expect(Object.keys(CONTROLLER_ERROR_STATUS).sort()).toEqual(
      [...ControllerErrorCode.options].sort(),
    );
  });

  it('accepts a code with a message and rejects an unknown code', () => {
    expect(ControllerError.safeParse({ code: 'DOCKER_TIMEOUT', message: 'timeout' }).success).toBe(
      true,
    );
    expect(ControllerError.safeParse({ code: 'OTHER', message: 'x' }).success).toBe(false);
  });
});

describe('timeouts', () => {
  it('make stop and restart wait longer than the Docker grace period', () => {
    expect(CONTROLLER_TIMEOUTS_MS.stop).toBeGreaterThan(STOP_GRACE_SECONDS * 1000);
    expect(CONTROLLER_TIMEOUTS_MS.restart).toBeGreaterThan(STOP_GRACE_SECONDS * 1000);
  });
});

describe('@dz/shared entry point', () => {
  it('does not re-export anything from the controller contract', () => {
    const exposed = Object.keys(shared);
    for (const name of Object.keys(controller)) {
      expect(exposed).not.toContain(name);
    }
  });
});
