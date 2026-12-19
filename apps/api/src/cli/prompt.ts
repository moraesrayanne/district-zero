import { createInterface } from 'node:readline/promises';
import { type Readable, type Writable } from 'node:stream';

// How a command asks the person something. Kept apart from Output: the question goes to the
// terminal, and the answer comes from the keyboard only when there is one.
export interface Prompter {
  // False when stdin is not a terminal (a pipe, `docker exec` without -t, a script).
  readonly interactive: boolean;
  // Anything but an explicit yes is a no.
  confirm(question: string): Promise<boolean>;
}

const YES_ANSWERS = new Set(['s', 'sim']);

export function createTerminalPrompter(
  input: Readable & { isTTY?: boolean },
  output: Pick<Writable, 'write'>,
): Prompter {
  return {
    interactive: input.isTTY === true,
    async confirm(question) {
      // The question goes where the person is looking, but not to stdout: that one is for what a
      // pipe may want to read.
      const reader = createInterface({ input, output: output as Writable });
      try {
        const answer = await reader.question(`${question} [s/N] `);
        return YES_ANSWERS.has(answer.trim().toLowerCase());
      } finally {
        reader.close();
      }
    },
  };
}
