import { type ContainerStats } from '@dz/shared/controller';

const GIB = 1024 ** 3;
const ONLINE_CPUS = 4;
const MEMORY_LIMIT_BYTES = 8 * GIB;

const CPU_PERIOD_S = 300;
const MEMORY_PERIOD_S = 1_800;
const RX_PERIOD_S = 240;
const TX_PERIOD_S = 360;

const RX_BASE_BPS = 1_500;
const TX_BASE_BPS = 6_000;
const SWING = 0.6;

// Pseudo-random in [0, 1) that depends only on the second, so the same clock gives the same curve.
function noise(second: number): number {
  const x = Math.sin(second * 12.9898) * 43_758.5453;
  return x - Math.floor(x);
}

// The total of a rate that swings around `base` with the period: its integral from 0 to `t`, so
// the counter only grows, as the one of a real container does.
function counter(base: number, period: number, seconds: number): number {
  const angle = (2 * Math.PI) / period;
  return Math.round(base * (seconds + (SWING * (1 - Math.cos(angle * seconds))) / angle));
}

// A smooth curve with a little noise, so the charts have a shape in development. Only the
// simulator uses it; the real controller reports what Docker says.
export function simulatedStats(uptimeSeconds: number, nowMs: number): ContainerStats {
  const seconds = Math.max(0, Math.floor(uptimeSeconds));
  const swell = Math.sin((2 * Math.PI * seconds) / CPU_PERIOD_S);
  const cpu = 110 + 70 * swell + 40 * noise(Math.floor(nowMs / 1000));
  const memory = 3 * GIB + 0.4 * GIB * Math.sin((2 * Math.PI * seconds) / MEMORY_PERIOD_S);

  return {
    observedAt: new Date(nowMs).toISOString(),
    cpuPercent: Math.round(Math.max(0, cpu) * 10) / 10,
    onlineCpus: ONLINE_CPUS,
    memoryBytes: Math.round(memory + (0.2 * GIB * seconds) / 3_600),
    memoryLimitBytes: MEMORY_LIMIT_BYTES,
    networkRxBytes: counter(RX_BASE_BPS, RX_PERIOD_S, seconds),
    networkTxBytes: counter(TX_BASE_BPS, TX_PERIOD_S, seconds),
  };
}
