import { describe, expect, it } from 'vitest';

import { formatTime } from '@/shared/utils/datetime';
import { makeMetricsHistory } from '@/test/msw';

import { summarizeHistory } from './summary';

const iso = (ms: number) => new Date(ms).toISOString();

describe('summarizeHistory', () => {
  it('says the average, the peak and when it was', () => {
    const history = makeMetricsHistory({ cpu: (index) => (index === 3 ? 90 : 10) });

    const text = summarizeHistory(history, 'cpu', '1h');

    expect(text).toContain('CPU na última hora: média 17%, máximo 90% às');
    expect(text).toContain(formatTime(iso(history.at[3]!)));
  });

  it('names each period without data with its reason', () => {
    const history = {
      ...makeMetricsHistory({ range: '24h' }),
      gaps: [
        {
          from: iso(Date.parse('2026-12-08T06:00:00Z')),
          to: iso(Date.parse('2026-12-08T06:20:00Z')),
          reason: 'server_off' as const,
        },
        {
          from: iso(Date.parse('2026-12-08T08:00:00Z')),
          to: iso(Date.parse('2026-12-08T08:10:00Z')),
          reason: 'no_data' as const,
        },
      ],
    };

    const text = summarizeHistory(history, 'cpu', '24h');

    expect(text).toContain('nas últimas 24 horas');
    expect(text).toContain('Servidor desligado das 03:00 às 03:20.');
    expect(text).toContain('Sem dados das 05:00 às 05:10.');
  });

  it('lists a few periods and counts the rest', () => {
    const gaps = Array.from({ length: 8 }, (_, index) => ({
      from: iso(Date.parse('2026-12-08T00:00:00Z') + index * 3_600_000),
      to: iso(Date.parse('2026-12-08T00:10:00Z') + index * 3_600_000),
      reason: 'server_off' as const,
    }));

    const text = summarizeHistory({ ...makeMetricsHistory(), gaps }, 'cpu', '1h');

    expect(text).toContain('E mais 2 períodos.');
  });

  it('says there are no values instead of inventing an average', () => {
    const text = summarizeHistory(makeMetricsHistory({ cpu: () => null }), 'cpu', '1h');

    expect(text).toBe('CPU na última hora: sem valores no período.');
  });

  it('gives both lines of the network', () => {
    const text = summarizeHistory(makeMetricsHistory(), 'net', '1h');

    expect(text).toContain('entrada média');
    expect(text).toContain('saída média');
  });
});
