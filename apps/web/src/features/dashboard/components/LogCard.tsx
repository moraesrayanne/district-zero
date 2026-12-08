import { Button } from '@/shared/ui/primitives/button';
import { toast } from '@/shared/ui/primitives/sonner';

// The last lines of the server log, for a start that failed or a server that stopped answering.
// The full log is a later area (Log), so the button says so for now.
export function LogCard({ lines }: { lines: string[] }) {
  return (
    <section
      aria-labelledby="log-card-title"
      className="flex items-stretch overflow-hidden rounded-lg border border-border bg-surface-2"
    >
      <div className="flex w-[200px] flex-none flex-col gap-2 border-r border-border p-(--dz-card-padding)">
        <h2 id="log-card-title" className="text-[12.5px] font-medium text-text-muted">
          Últimas linhas do log
        </h2>
        <p className="text-xs leading-normal text-text-muted">
          Mostra o que o servidor registrou antes do erro.
        </p>
        <Button
          variant="secondary"
          size="sm"
          className="mt-auto self-start px-3 py-1.5 text-[12.5px]"
          onClick={() => toast.info('O log completo chega em uma próxima versão.')}
        >
          Ver log completo
        </Button>
      </div>
      <pre
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
        tabIndex={0}
        aria-label="Últimas linhas do log"
        className="m-0 min-w-0 flex-1 overflow-x-auto bg-log-bg px-4 py-3 font-mono text-xs leading-[1.65] whitespace-pre text-text-soft"
      >
        {lines.join('\n')}
      </pre>
    </section>
  );
}
