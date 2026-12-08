// The `owner` file inside backup.lock/: plain `key=value` lines, easy to write and read in bash.
// docs/runbook/backup-lock.md is the contract shared with backup.sh.
export type LockOwner = 'backup' | 'dashboard';

export interface OwnerFile {
  owner: LockOwner;
  // Only the dashboard writes these two.
  token?: string;
  purpose?: string;
  // Seconds since 1970, UTC.
  acquiredAt: number;
  heartbeatAt?: number;
}

export function serializeOwnerFile(file: OwnerFile): string {
  const lines = [`owner=${file.owner}`];
  if (file.token !== undefined) lines.push(`token=${file.token}`);
  if (file.purpose !== undefined) lines.push(`purpose=${file.purpose}`);
  lines.push(`acquired_at=${file.acquiredAt}`);
  if (file.heartbeatAt !== undefined) lines.push(`heartbeat_at=${file.heartbeatAt}`);
  return `${lines.join('\n')}\n`;
}

function parseSeconds(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d{1,12}$/.test(value)) return undefined;
  return Number(value);
}

// null when the text is not an owner file the dashboard can trust. The caller then treats the
// lock as the backup's, with the folder's modification time (the script may have died between
// the mkdir and the write).
export function parseOwnerFile(text: string): OwnerFile | null {
  const values = new Map<string, string>();
  for (const line of text.split('\n')) {
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }

  const owner = values.get('owner');
  if (owner !== 'backup' && owner !== 'dashboard') return null;
  const acquiredAt = parseSeconds(values.get('acquired_at'));
  if (acquiredAt === undefined) return null;

  const file: OwnerFile = { owner, acquiredAt };
  const token = values.get('token');
  if (token) file.token = token;
  const purpose = values.get('purpose');
  if (purpose) file.purpose = purpose;
  const heartbeatAt = parseSeconds(values.get('heartbeat_at'));
  if (heartbeatAt !== undefined) file.heartbeatAt = heartbeatAt;
  return file;
}
