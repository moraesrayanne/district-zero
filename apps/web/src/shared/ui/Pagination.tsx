import { cn } from '@/shared/utils/cn';
import { formatNumber } from '@/shared/utils/number';

interface PaginationProps {
  page: number;
  perPage: number;
  total: number;
  onPageChange: (page: number) => void;
  className?: string;
}

// The pages around the current one: 1 2 3 … 352. Gaps are null and show as an ellipsis.
function visiblePages(page: number, last: number): (number | null)[] {
  if (last <= 6) return Array.from({ length: last }, (_, index) => index + 1);
  const start = Math.min(Math.max(page - 1, 1), 3);
  const head = [start, start + 1, start + 2].filter((candidate) => candidate < last);
  return [...head, null, last];
}

const BOX = 'grid size-8 place-items-center rounded-sm';

function Pagination({ page, perPage, total, onPageChange, className }: PaginationProps) {
  const last = Math.max(1, Math.ceil(total / perPage));
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  const to = Math.min(page * perPage, total);

  return (
    <div
      className={cn('flex items-center justify-between text-[12.5px] text-text-muted', className)}
    >
      <span>
        Mostrando {formatNumber(from, 0)}–{formatNumber(to, 0)} de {formatNumber(total, 0)}
      </span>
      <nav aria-label="Paginação" className="flex items-center gap-1 text-[13px] font-medium">
        <button
          type="button"
          aria-label="Página anterior"
          aria-disabled={page <= 1 || undefined}
          onClick={() => {
            if (page > 1) onPageChange(page - 1);
          }}
          className={cn(BOX, page <= 1 ? 'cursor-not-allowed text-text-subtle' : 'text-text')}
        >
          <span aria-hidden>‹</span>
        </button>
        {visiblePages(page, last).map((candidate, index) =>
          candidate === null ? (
            <span key={`gap-${index}`} aria-hidden className="px-1">
              …
            </span>
          ) : (
            <button
              key={candidate}
              type="button"
              aria-label={`Página ${candidate}`}
              aria-current={candidate === page ? 'page' : undefined}
              onClick={() => {
                onPageChange(candidate);
              }}
              className={cn(
                BOX,
                'cursor-pointer text-text-muted hover:text-text',
                candidate === page && 'border border-border-strong bg-surface-3 text-text',
              )}
            >
              {candidate}
            </button>
          ),
        )}
        <button
          type="button"
          aria-label="Próxima página"
          aria-disabled={page >= last || undefined}
          onClick={() => {
            if (page < last) onPageChange(page + 1);
          }}
          className={cn(BOX, page >= last ? 'cursor-not-allowed text-text-subtle' : 'text-text')}
        >
          <span aria-hidden>›</span>
        </button>
      </nav>
    </div>
  );
}

export { Pagination };
export type { PaginationProps };
