import { useEffect, useRef } from 'react';

// The lines are plain text rendered by React, never HTML. A long line wraps inside the block, so
// the page never scrolls sideways; the block scrolls by itself, starting at the end.
export function LogExcerpt({ lines, truncated }: { lines: string[]; truncated: boolean }) {
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const block = ref.current;
    if (block) block.scrollTop = block.scrollHeight;
  }, [lines]);

  return (
    <pre
      ref={ref}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
      tabIndex={0}
      aria-label="Últimas linhas do log"
      className="m-0 max-h-[280px] min-w-0 flex-1 overflow-y-auto bg-log-bg px-4 py-3 font-mono text-xs leading-[1.65] break-words whitespace-pre-wrap text-text-soft"
    >
      {truncated && 'Só as últimas linhas aparecem aqui. O log completo mostra toda a tentativa.\n'}
      {lines.join('\n')}
    </pre>
  );
}
