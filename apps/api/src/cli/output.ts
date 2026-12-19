import { type Writable } from 'node:stream';

// What the person reads goes to stdout and the problems to stderr, so a command can be piped
// without the messages getting in the way. The technical log is a separate thing (the logger).
export interface Output {
  line(text?: string): void;
  error(text: string): void;
}

export function createStreamOutput(
  stdout: Pick<Writable, 'write'>,
  stderr: Pick<Writable, 'write'>,
): Output {
  return {
    line: (text = '') => void stdout.write(`${text}\n`),
    error: (text) => void stderr.write(`${text}\n`),
  };
}
