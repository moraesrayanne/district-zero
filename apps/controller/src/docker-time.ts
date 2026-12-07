const RFC3339 = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;

// Docker's "never happened" value, such as the finish time of a container that never stopped.
const ZERO_TIME_PREFIX = '0001-01-01';

// Docker writes up to nanoseconds; the contract carries milliseconds.
export function parseDockerTime(text: string): string | undefined {
  const match = RFC3339.exec(text);
  if (!match) return undefined;
  const [, base, fraction = '', zone] = match;
  const date = new Date(`${base}.${fraction.padEnd(3, '0').slice(0, 3)}${zone}`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

export function parseDockerStateTime(text: string): string | null {
  if (text.startsWith(ZERO_TIME_PREFIX)) return null;
  return parseDockerTime(text) ?? null;
}
