import { type Output } from './output';

// Output that keeps what was written, for tests. Not used by the entry point.
export function createMemoryOutput(): Output & { stdout: () => string; stderr: () => string } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    line: (text = '') => void out.push(`${text}\n`),
    error: (text) => void err.push(`${text}\n`),
    stdout: () => out.join(''),
    stderr: () => err.join(''),
  };
}
