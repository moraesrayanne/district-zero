import { LOG_LINE_MAX_LENGTH, LogLine } from '@dz/shared/controller';
import { describe, expect, it } from 'vitest';

import { createLogDecoder, readLogLines } from './log-stream';
import { logFrame as frame } from './test-support/docker-fixtures';

const STAMP = '2026-01-01T10:00:00.123456789Z';

function decode(chunks: Buffer[], multiplexed = true): LogLine[] {
  const decoder = createLogDecoder(multiplexed);
  const lines = chunks.flatMap((chunk) => decoder.push(chunk));
  return [...lines, ...decoder.end()];
}

function splitEvery(bytes: Buffer, size: number): Buffer[] {
  const parts: Buffer[] = [];
  for (let at = 0; at < bytes.length; at += size) parts.push(bytes.subarray(at, at + size));
  return parts;
}

const AT = '2026-01-01T10:00:00.123Z';

describe('createLogDecoder', () => {
  describe('multiplexed stream', () => {
    const interleaved = Buffer.concat([
      frame('stdout', `${STAMP} first out\n`),
      frame('stderr', `${STAMP} first err\n`),
      frame('stdout', `${STAMP} second out\n${STAMP} third out\n`),
    ]);
    const expected: LogLine[] = [
      { stream: 'stdout', at: AT, text: 'first out' },
      { stream: 'stderr', at: AT, text: 'first err' },
      { stream: 'stdout', at: AT, text: 'second out' },
      { stream: 'stdout', at: AT, text: 'third out' },
    ];

    it('sends each line to the stream of its frame', () => {
      expect(decode([interleaved])).toEqual(expected);
    });

    it('gives the same output when the bytes arrive in three chunks', () => {
      const third = Math.ceil(interleaved.length / 3);

      expect(decode(splitEvery(interleaved, third))).toEqual(expected);
    });

    it.each([1, 2, 3, 5, 7, 8, 9])('gives the same output with chunks of %i bytes', (size) => {
      expect(decode(splitEvery(interleaved, size))).toEqual(expected);
    });

    it('survives a chunk boundary in the middle of a header', () => {
      const bytes = frame('stderr', `${STAMP} split header\n`);

      const lines = decode([bytes.subarray(0, 3), bytes.subarray(3, 6), bytes.subarray(6)]);

      expect(lines).toEqual([{ stream: 'stderr', at: AT, text: 'split header' }]);
    });

    it('joins a line that continues in the next frame of the same stream', () => {
      const lines = decode([
        frame('stdout', `${STAMP} part one `),
        frame('stderr', `${STAMP} other\n`),
        frame('stdout', 'part two\n'),
      ]);

      expect(lines).toEqual([
        { stream: 'stderr', at: AT, text: 'other' },
        { stream: 'stdout', at: AT, text: 'part one part two' },
      ]);
    });

    it('delivers a last line that has no newline', () => {
      expect(decode([frame('stdout', `${STAMP} unfinished`)])).toEqual([
        { stream: 'stdout', at: AT, text: 'unfinished' },
      ]);
    });

    it('delivers an empty line and a line with only a timestamp', () => {
      expect(decode([frame('stdout', `${STAMP} \n${STAMP}\n`)])).toEqual([
        { stream: 'stdout', at: AT, text: '' },
        { stream: 'stdout', at: AT, text: '' },
      ]);
    });

    it('ignores empty frames, stdin frames and unknown frame types', () => {
      const unknown = frame('stdout', 'dropped\n');
      unknown.writeUInt8(7, 0);
      const stdin = frame('stdout', 'dropped\n');
      stdin.writeUInt8(0, 0);

      const lines = decode([
        frame('stdout', ''),
        unknown,
        stdin,
        frame('stdout', `${STAMP} kept\n`),
      ]);

      expect(lines).toEqual([{ stream: 'stdout', at: AT, text: 'kept' }]);
    });

    it('keeps a multi-byte character that is split across frames', () => {
      const bytes = Buffer.from(`${STAMP} café \u{1f600}\n`, 'utf8');
      const cut = bytes.length - 4;
      const split = Buffer.concat([
        frame('stdout', ''),
        // Docker can cut a frame anywhere, so the character is halved between two frames.
        Buffer.concat([frameOf(bytes.subarray(0, cut)), frameOf(bytes.subarray(cut))]),
      ]);

      expect(decode([split])).toEqual([{ stream: 'stdout', at: AT, text: 'café \u{1f600}' }]);
    });
  });

  describe('line handling', () => {
    it('removes the carriage return of a CRLF line', () => {
      expect(decode([frame('stdout', `${STAMP} windows\r\n${STAMP} lone\r`)])).toEqual([
        { stream: 'stdout', at: AT, text: 'windows' },
        { stream: 'stdout', at: AT, text: 'lone' },
      ]);
    });

    it('cuts a line of 20 KB to the contract limit', () => {
      const long = 'x'.repeat(20_000);

      const [line, ...rest] = decode([frame('stdout', `${STAMP} ${long}\n${STAMP} next\n`)]);

      expect(line?.text).toBe('x'.repeat(LOG_LINE_MAX_LENGTH));
      expect(LogLine.safeParse(line).success).toBe(true);
      expect(rest).toEqual([{ stream: 'stdout', at: AT, text: 'next' }]);
    });

    it('does not keep a lone half of a surrogate pair when it cuts', () => {
      const text = `${'x'.repeat(LOG_LINE_MAX_LENGTH - 1)}\u{1f600}`;

      const [line] = decode([frame('stdout', `${STAMP} ${text}\n`)]);

      expect(line?.text).toBe('x'.repeat(LOG_LINE_MAX_LENGTH - 1));
    });

    it('drops the rest of a huge line without a newline instead of growing', () => {
      const huge = 'y'.repeat(300_000);

      const lines = decode([frame('stdout', `${STAMP} ${huge}\n${STAMP} after\n`)]);

      expect(lines).toHaveLength(2);
      expect(lines[0]?.text).toHaveLength(LOG_LINE_MAX_LENGTH);
      expect(lines[1]?.text).toBe('after');
    });

    it('turns a timestamp with nanoseconds into ISO with milliseconds', () => {
      const lines = decode([
        frame('stdout', '2026-03-04T05:06:07.987654321Z a\n2026-03-04T05:06:07Z b\n'),
      ]);

      expect(lines.map((line) => line.at)).toEqual([
        '2026-03-04T05:06:07.987Z',
        '2026-03-04T05:06:07.000Z',
      ]);
    });

    it('keeps a line without a timestamp whole and stamps it with the current time', () => {
      const [line] = decode([frame('stdout', 'no stamp here\n')]);

      expect(line?.text).toBe('no stamp here');
      expect(Date.parse(line?.at ?? '')).not.toBeNaN();
    });
  });

  describe('raw stream (container with a TTY)', () => {
    it('sends everything to stdout', () => {
      const raw = Buffer.from(`${STAMP} one\r\n${STAMP} two\r\n${STAMP} three`, 'utf8');

      expect(decode(splitEvery(raw, 4), false)).toEqual([
        { stream: 'stdout', at: AT, text: 'one' },
        { stream: 'stdout', at: AT, text: 'two' },
        { stream: 'stdout', at: AT, text: 'three' },
      ]);
    });

    it('does not read bytes as frame headers', () => {
      const raw = Buffer.from(
        `${STAMP} \u0001\u0000\u0000\u0000\u0000\u0000\u0000\u0005abc\n`,
        'utf8',
      );

      const [line] = decode([raw], false);

      expect(line?.stream).toBe('stdout');
    });
  });
});

function frameOf(bytes: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt8(1, 0);
  header.writeUInt32BE(bytes.length, 4);
  return Buffer.concat([header, bytes]);
}

describe('readLogLines', () => {
  async function* chunksOf(...chunks: Buffer[]): AsyncGenerator<Buffer> {
    await Promise.resolve();
    yield* chunks;
  }

  async function collect(source: AsyncIterable<LogLine>): Promise<LogLine[]> {
    const lines: LogLine[] = [];
    for await (const line of source) lines.push(line);
    return lines;
  }

  it('yields lines as chunks arrive and flushes the rest at the end', async () => {
    const bytes = Buffer.concat([
      frame('stdout', `${STAMP} a\n`),
      frame('stderr', `${STAMP} b\n${STAMP} c`),
    ]);

    const lines = await collect(readLogLines(chunksOf(...splitEvery(bytes, 6)), true));

    expect(lines.map((line) => `${line.stream}:${line.text}`)).toEqual([
      'stdout:a',
      'stderr:b',
      'stderr:c',
    ]);
  });

  it('yields nothing for an empty stream', async () => {
    expect(await collect(readLogLines(chunksOf(), true))).toEqual([]);
  });
});
