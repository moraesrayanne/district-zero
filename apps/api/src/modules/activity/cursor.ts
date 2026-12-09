// The cursor of the timeline is the position of the last item of a page, `<at in ms>:<id>`, in
// base64url. The client treats it as opaque; the API checks it, because a client can send anything.
export interface ActivityCursor {
  at: number;
  id: number;
}

export function encodeCursor({ at, id }: ActivityCursor): string {
  return Buffer.from(`${at}:${id}`, 'utf8').toString('base64url');
}

const POSITION = /^(\d{1,16}):(\d{1,16})$/;

// Undefined for anything that is not exactly what `encodeCursor` makes.
export function decodeCursor(cursor: string): ActivityCursor | undefined {
  const match = POSITION.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
  if (!match) return undefined;
  const position = { at: Number(match[1]), id: Number(match[2]) };
  if (!Number.isSafeInteger(position.at) || !Number.isSafeInteger(position.id)) return undefined;
  return encodeCursor(position) === cursor ? position : undefined;
}
