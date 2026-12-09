export interface DiskReading {
  usedBytes: number;
  totalBytes: number;
}

// The disk where the game volume lives. Throws when it cannot be read.
export interface DiskUsage {
  read(): Promise<DiskReading>;
}
