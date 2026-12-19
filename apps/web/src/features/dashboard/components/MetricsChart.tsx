import type { MetricsRange } from '@dz/shared';
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';

import { formatShortDay } from '../format';
import { formatDateTime, formatTime } from '@/shared/utils/datetime';
import { formatRate } from '@/shared/utils/number';
import { APP_TIME_ZONE } from '@/shared/utils/datetime';

import type { ChartModel } from '../metrics/chart-model';
import { GAP_LABELS } from '../metrics/summary';

const HEIGHT = 150;
// A band narrower than this has no room for its label: the legend and the text summary say it.
const LABEL_MIN_WIDTH = 90;
const HATCH_SIZE = 8;
const MIN_RATE_TOP = 1024;
const LINE_COLORS = ['--dz-text', '--dz-mark-changed'] as const;

interface MetricsChartProps {
  model: ChartModel;
  range: MetricsRange;
  // The accessible name and the id of the text that describes the chart for whoever cannot see it.
  label: string;
  describedBy: string;
}

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function hatchPattern(color: string, background: string): CanvasPattern | string {
  const tile = document.createElement('canvas');
  tile.width = HATCH_SIZE;
  tile.height = HATCH_SIZE;
  const context = tile.getContext('2d');
  if (!context) return background;
  context.fillStyle = background;
  context.fillRect(0, 0, HATCH_SIZE, HATCH_SIZE);
  context.strokeStyle = color;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0, HATCH_SIZE);
  context.lineTo(HATCH_SIZE, 0);
  context.stroke();
  return context.createPattern(tile, 'repeat') ?? background;
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

function columnsOf(model: ChartModel): uPlot.AlignedData {
  return [model.at.map((ms) => ms / 1000), ...model.lines.map((line) => line.values)];
}

// The history on a canvas (ADR-0011). The numbers are drawn here; what a screen reader reads is
// the summary the card writes, tied to the chart by `aria-describedby`.
export default function MetricsChart({ model, range, label, describedBy }: MetricsChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const latest = useRef(model);

  // A new point (or series): the data and the gaps change, the chart stays. It comes first so that
  // a chart made for a new range starts from the new series.
  useEffect(() => {
    latest.current = model;
    plot.current?.setData(columnsOf(model));
  }, [model]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;

    const first = latest.current;
    const text = token('--dz-text-muted');
    const grid = token('--dz-chart-grid');
    const band = token('--dz-surface-sunken');
    const pattern = hatchPattern(token('--dz-border-hover'), band);

    const tip = document.createElement('div');
    tip.className =
      'pointer-events-none absolute top-0 z-10 hidden max-w-[min(280px,90%)] rounded-md border border-border-strong bg-surface-3 px-2 py-1 text-xs leading-snug text-text';
    element.appendChild(tip);

    let cursorIndex: number | null = null;

    function gapAt(seconds: number) {
      const ms = seconds * 1000;
      return latest.current.gaps.find((gap) => ms >= gap.from && ms < gap.to);
    }

    function showTip(u: uPlot, index: number | null) {
      if (index === null || index < 0 || index >= latest.current.at.length) {
        tip.classList.add('hidden');
        return;
      }
      const at = latest.current.at[index] ?? 0;
      const gap = gapAt(at / 1000);
      const values = latest.current.lines.map((line) => {
        const value = line.values[index];
        return value === null || value === undefined
          ? null
          : `${line.label}: ${line.format(value)}`;
      });
      const body = values.every((value) => value === null)
        ? [gap ? GAP_LABELS[gap.reason] : 'Sem dados']
        : values.filter((value): value is string => value !== null);
      tip.replaceChildren(
        ...[formatDateTime(new Date(at)), ...body].map((line) => {
          const row = document.createElement('div');
          row.textContent = line;
          return row;
        }),
      );
      tip.classList.remove('hidden');
      const left = u.valToPos(at / 1000, 'x');
      tip.style.left = `${Math.max(0, Math.min(left + 10, element!.clientWidth - tip.offsetWidth))}px`;
    }

    const rate = first.scale === 'rate';
    const options: uPlot.Options = {
      width: element.clientWidth,
      height: HEIGHT,
      padding: [8, 8, 0, 0],
      legend: { show: false },
      tzDate: (seconds) => uPlot.tzDate(new Date(seconds * 1000), APP_TIME_ZONE),
      scales: {
        x: { time: true },
        y: {
          range: rate ? (_u, _min, max) => [0, Math.max(max * 1.15, MIN_RATE_TOP)] : [0, 100],
        },
      },
      series: [
        {},
        ...first.lines.map((line, index) => ({
          label: line.label,
          stroke: token(LINE_COLORS[index] ?? LINE_COLORS[0]),
          width: 1.5,
          dash: line.dashed ? [6, 4] : undefined,
          spanGaps: false,
          points: { show: false },
        })),
      ],
      axes: [
        {
          stroke: text,
          grid: { stroke: grid },
          ticks: { show: false },
          values: (_u, splits) =>
            splits.map((seconds) =>
              range === '7d' ? formatShortDay(iso(seconds)) : formatTime(iso(seconds)),
            ),
        },
        {
          stroke: text,
          grid: { stroke: grid },
          ticks: { show: false },
          size: rate ? 64 : 34,
          splits: rate ? undefined : () => [0, 50, 100],
          values: (_u, splits) => splits.map((value) => (rate ? formatRate(value) : String(value))),
        },
      ],
      cursor: { drag: { x: false, y: false }, points: { size: 6 } },
      hooks: {
        drawClear: [
          (u) => {
            const { ctx } = u;
            const { top, height } = u.bbox;
            ctx.save();
            for (const gap of latest.current.gaps) {
              const start = u.valToPos(gap.from / 1000, 'x', true);
              const end = u.valToPos(gap.to / 1000, 'x', true);
              ctx.fillStyle = pattern;
              ctx.fillRect(start, top, end - start, height);
              if (end - start < LABEL_MIN_WIDTH * devicePixelRatio) continue;
              ctx.fillStyle = token('--dz-text');
              ctx.font = `${12 * devicePixelRatio}px ${token('--dz-font-sans')}`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(GAP_LABELS[gap.reason], (start + end) / 2, top + height / 2);
            }
            ctx.restore();
          },
        ],
        setCursor: [(u) => showTip(u, u.cursor.idx ?? null)],
      },
    };

    const chart = new uPlot(options, columnsOf(first), element);
    plot.current = chart;

    // uPlot follows the mouse only: touch and keyboard are ours.
    const over = chart.over;
    over.style.touchAction = 'pan-y';
    const follow = (event: PointerEvent) => {
      const box = over.getBoundingClientRect();
      chart.setCursor({ left: event.clientX - box.left, top: event.clientY - box.top });
    };
    over.addEventListener('pointermove', follow);
    over.addEventListener('pointerdown', follow);

    const moveTo = (index: number) => {
      const size = latest.current.at.length;
      cursorIndex = Math.max(0, Math.min(size - 1, index));
      const at = latest.current.at[cursorIndex] ?? 0;
      chart.setCursor({ left: chart.valToPos(at / 1000, 'x'), top: HEIGHT / 2 });
    };
    const onKey = (event: KeyboardEvent) => {
      const size = latest.current.at.length;
      const keys: Record<string, () => void> = {
        ArrowLeft: () => moveTo((cursorIndex ?? size) - 1),
        ArrowRight: () => moveTo((cursorIndex ?? size - 2) + 1),
        Home: () => moveTo(0),
        End: () => moveTo(size - 1),
        Escape: () => {
          cursorIndex = null;
          chart.setCursor({ left: -10, top: -10 });
        },
      };
      const action = keys[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    element.addEventListener('keydown', onKey);

    const observer = new ResizeObserver(() => {
      chart.setSize({ width: element.clientWidth, height: HEIGHT });
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
      element.removeEventListener('keydown', onKey);
      chart.destroy();
      plot.current = null;
      tip.remove();
    };
  }, [range]);

  return (
    <div
      ref={host}
      role="img"
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard moves the reading along the chart
      tabIndex={0}
      aria-label={label}
      aria-describedby={describedBy}
      className="relative h-[150px] w-full"
    />
  );
}
