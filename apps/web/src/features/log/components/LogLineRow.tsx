import { cn } from '@/shared/utils/cn';

import { formatLogTime, LEVEL_LABEL } from '../format';
import type { LogLevel, LogLine } from '../types';

// The level sets the color of its word and of the message; an error also tints the whole line.
// The word (INFO, WARN, ERROR) says it too, so the color is never the only sign.
const LEVEL_CLASSES: Record<LogLevel, { level: string; message: string; row?: string }> = {
  info: { level: 'text-text-muted', message: 'text-text-soft' },
  warn: { level: 'text-state-transition-fg', message: 'text-text' },
  error: { level: 'text-state-fault-fg', message: 'text-danger-title', row: 'bg-danger/7' },
};

export function LogLineRow({ line }: { line: LogLine }) {
  const classes = LEVEL_CLASSES[line.level];

  return (
    <div className={cn('grid grid-cols-[76px_56px_1fr] gap-2.5 px-3.5', classes.row)}>
      <span className="text-text-faint">{formatLogTime(line.at)}</span>
      <span className={classes.level}>{LEVEL_LABEL[line.level]}</span>
      <span className={cn('break-words whitespace-pre-wrap', classes.message)}>{line.text}</span>
    </div>
  );
}
