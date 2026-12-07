import { LOG_LINE_MAX_LENGTH, type LogLine } from '@dz/shared/controller';

import { parseDockerTime } from './docker-time';

type StreamName = LogLine['stream'];

const HEADER_BYTES = 8;
const STDOUT_FRAME = 1;
const STDERR_FRAME = 2;
const NEWLINE = 0x0a;

// Room for the timestamp plus a text of the maximum length in 4-byte characters. A longer line
// is read up to here and the rest is dropped, so a line without a newline cannot grow memory.
const MAX_LINE_BYTES = LOG_LINE_MAX_LENGTH * 4 + 64;

export interface LogDecoder {
  push(chunk: Buffer): LogLine[];
  end(): LogLine[];
}

function truncate(text: string): string {
  if (text.length <= LOG_LINE_MAX_LENGTH) return text;
  const last = text.charCodeAt(LOG_LINE_MAX_LENGTH - 1);
  const isHighSurrogate = last >= 0xd800 && last <= 0xdbff;
  return text.slice(0, isHighSurrogate ? LOG_LINE_MAX_LENGTH - 1 : LOG_LINE_MAX_LENGTH);
}

// Every line starts with the timestamp Docker adds for `timestamps=1`, then a space.
function toLogLine(stream: StreamName, bytes: Buffer): LogLine {
  const line = bytes.toString('utf8');
  const space = line.indexOf(' ');
  const at = parseDockerTime(space === -1 ? line : line.slice(0, space));
  const body = at === undefined ? line : space === -1 ? '' : line.slice(space + 1);
  const text = body.endsWith('\r') ? body.slice(0, -1) : body;
  return { stream, at: at ?? new Date().toISOString(), text: truncate(text) };
}

// Splitting on the byte 0x0a is safe for UTF-8: it never appears inside a multi-byte character.
function createLineSplitter(stream: StreamName, emit: (line: LogLine) => void) {
  let pending: Buffer[] = [];
  let pendingBytes = 0;

  function append(bytes: Buffer): void {
    const room = MAX_LINE_BYTES - pendingBytes;
    if (room <= 0) return;
    const kept = bytes.length > room ? bytes.subarray(0, room) : bytes;
    pending.push(kept);
    pendingBytes += kept.length;
  }

  function finishLine(): void {
    const bytes = Buffer.concat(pending, pendingBytes);
    pending = [];
    pendingBytes = 0;
    emit(toLogLine(stream, bytes));
  }

  return {
    push(chunk: Buffer): void {
      let start = 0;
      for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
        append(chunk.subarray(start, end));
        finishLine();
        start = end + 1;
      }
      append(chunk.subarray(start));
    },
    end(): void {
      if (pendingBytes > 0) finishLine();
    },
  };
}

// `multiplexed` is true when the container has no TTY: Docker then wraps the output in frames,
// an 8-byte header (byte 0 = 1 stdout or 2 stderr, bytes 4 to 7 = size, big-endian) and the
// content. A frame can arrive split across chunks, even in the middle of its header.
export function createLogDecoder(multiplexed: boolean): LogDecoder {
  const ready: LogLine[] = [];
  const emit = (line: LogLine) => void ready.push(line);
  const stdout = createLineSplitter('stdout', emit);
  const stderr = createLineSplitter('stderr', emit);
  const take = () => ready.splice(0);

  if (!multiplexed) {
    return {
      push(chunk) {
        stdout.push(chunk);
        return take();
      },
      end() {
        stdout.end();
        return take();
      },
    };
  }

  let header = Buffer.alloc(0);
  let remaining = 0;
  let target: ReturnType<typeof createLineSplitter> | undefined;

  function readHeader(chunk: Buffer, offset: number): number {
    const part = chunk.subarray(offset, offset + HEADER_BYTES - header.length);
    header = Buffer.concat([header, part]);
    if (header.length < HEADER_BYTES) return part.length;
    const kind = header.readUInt8(0);
    target = kind === STDOUT_FRAME ? stdout : kind === STDERR_FRAME ? stderr : undefined;
    remaining = header.readUInt32BE(4);
    header = Buffer.alloc(0);
    return part.length;
  }

  return {
    push(chunk) {
      let offset = 0;
      while (offset < chunk.length) {
        if (remaining === 0) {
          offset += readHeader(chunk, offset);
          continue;
        }
        const part = chunk.subarray(offset, offset + remaining);
        offset += part.length;
        remaining -= part.length;
        target?.push(part);
      }
      return take();
    },
    end() {
      stdout.end();
      stderr.end();
      return take();
    },
  };
}

export async function* readLogLines(
  chunks: AsyncIterable<Buffer>,
  multiplexed: boolean,
): AsyncGenerator<LogLine> {
  const decoder = createLogDecoder(multiplexed);
  for await (const chunk of chunks) yield* decoder.push(chunk);
  yield* decoder.end();
}
