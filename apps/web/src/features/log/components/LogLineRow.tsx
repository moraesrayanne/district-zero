import { cn } from '@/shared/utils/cn';

import type { LogLevel, LogLine } from '../types';

// The level sets the color of its word and of the message; an error also tints the whole line.
const LEVEL_CLASSES: Record<LogLevel, { level: string; message: string; row?: string }> = {
  INFO: { level: 'text-text-muted', message: 'text-text-soft' },
  WARN: { level: 'text-state-transition-fg', message: 'text-text' },
  ERROR: { level: 'text-state-fault-fg', message: 'text-danger-title', row: 'bg-danger/7' },
};

export function LogLineRow({ line }: { line: LogLine }) {
  const classes = LEVEL_CLASSES[line.level];

  return (
    <div className={cn('grid grid-cols-[76px_56px_1fr] gap-2.5 px-3.5', classes.row)}>
      <span className="text-text-faint">{line.time}</span>
      <span className={classes.level}>{line.level}</span>
      <span className={cn('break-words whitespace-pre-wrap', classes.message)}>{line.message}</span>
    </div>
  );
}
