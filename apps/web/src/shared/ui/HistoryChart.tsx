import { METRIC_LABELS, type HistoryRange, type MetricId } from './metrics';

interface HistoryGap {
  // Fractions of the period, from 0 (oldest) to 1 (now).
  from: number;
  to: number;
  label: string;
}

interface HistoryChartProps {
  metric: MetricId;
  range: HistoryRange;
  // Percent of the scale (0 to 100), oldest first, spread evenly over the period.
  series: number[];
  // Periods without data. They are not errors: the server was off. A point inside one is skipped.
  gaps: HistoryGap[];
  className?: string;
}

const WIDTH = 860;
const HEIGHT = 150;
const LEFT = 34;
const TOP = 16;
const BOTTOM = 116;
const LABEL_MIN_WIDTH = 50;

const X_LABELS: Record<HistoryRange, string[]> = {
  '1h': ['−60 min', '−45', '−30', '−15', 'agora'],
  '24h': ['06:00', '12:00', '18:00', '00:00', 'agora'],
  '7d': ['sáb', 'dom', 'seg', 'ter', 'qua', 'qui', 'sex'],
};

const Y_LABELS = ['100', '50', '0'];

type Point = [number, number];

function xOf(fraction: number): number {
  return LEFT + fraction * (WIDTH - LEFT);
}

// Splits the series where a gap starts, so the line breaks instead of crossing the gap.
function toRuns(series: number[], gaps: HistoryGap[]): Point[][] {
  const runs: Point[][] = [];
  let run: Point[] = [];
  series.forEach((value, index) => {
    const fraction = series.length > 1 ? index / (series.length - 1) : 0;
    if (gaps.some((gap) => fraction >= gap.from && fraction <= gap.to)) {
      if (run.length > 0) runs.push(run);
      run = [];
      return;
    }
    run.push([xOf(fraction), BOTTOM - (value / 100) * (BOTTOM - TOP)]);
  });
  if (run.length > 0) runs.push(run);
  return runs;
}

function linePath(run: Point[]): string {
  return run
    .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' ');
}

function textAnchor(index: number, count: number) {
  if (index === 0) return 'start';
  return index === count - 1 ? 'end' : 'middle';
}

// A small SVG of its own instead of a chart library: three lines of grid, one line per run of
// data and a quiet band, with its label, for each period the server was off.
function HistoryChart({ metric, range, series, gaps, className }: HistoryChartProps) {
  const label = METRIC_LABELS[metric];
  const runs = toRuns(series, gaps);
  const xLabels = X_LABELS[range];
  const description = gaps.length
    ? `Histórico de ${label}, com períodos em que o servidor estava desligado`
    : `Histórico de ${label}`;

  return (
    <div className={className}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={description}
        className="block h-[150px] w-full"
      >
        {[TOP, (TOP + BOTTOM) / 2, BOTTOM].map((y, index) => (
          <g key={y}>
            <line x1={LEFT} x2={WIDTH} y1={y} y2={y} className="stroke-chart-grid" />
            <text x={0} y={y + 4} fontSize={10} className="fill-text-faint font-mono">
              {Y_LABELS[index]}
            </text>
          </g>
        ))}
        {gaps.map(({ from, to, label: gapLabel }) => {
          const start = xOf(from);
          const end = xOf(to);
          return (
            <g key={`${from}-${to}`}>
              <rect
                x={start}
                y={TOP}
                width={end - start}
                height={BOTTOM - TOP}
                className="fill-surface-sunken"
              />
              {end - start > LABEL_MIN_WIDTH && (
                <text
                  x={(start + end) / 2}
                  y={(TOP + BOTTOM) / 2 + 4}
                  textAnchor="middle"
                  fontSize={11.5}
                  className="fill-text-muted"
                >
                  {gapLabel}
                </text>
              )}
            </g>
          );
        })}
        {runs.map((run) => {
          const first = run[0];
          const last = run[run.length - 1];
          if (!first || !last) return null;
          const d = linePath(run);
          return (
            <g key={first[0]}>
              <path
                d={`${d} L${last[0].toFixed(1)} ${BOTTOM} L${first[0].toFixed(1)} ${BOTTOM}Z`}
                fill="var(--dz-text)"
                fillOpacity={0.05}
              />
              <path
                d={d}
                fill="none"
                stroke="var(--dz-text)"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            </g>
          );
        })}
        {xLabels.map((text, index) => (
          <text
            key={text}
            x={xOf(index / (xLabels.length - 1))}
            y={142}
            fontSize={10}
            textAnchor={textAnchor(index, xLabels.length)}
            className="fill-text-faint font-mono"
          >
            {text}
          </text>
        ))}
      </svg>
      <div className="mt-1.5 flex gap-4 text-xs text-text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-3 bg-text" />
          {label}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-2.5 w-3 rounded-[2px] bg-surface-3" />
          Servidor desligado (sem dados, normal)
        </span>
      </div>
    </div>
  );
}

export { HistoryChart };
export type { HistoryChartProps, HistoryGap };
