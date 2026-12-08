import { Link } from '@tanstack/react-router';

// The mods waiting for the next start. Not the shared Banner: the design draws this one as a
// quiet strip of the "alterado" blue, with a link to the Painel where the start happens.
export function PendingBanner({ pending }: { pending: string[] }) {
  if (pending.length === 0) return null;

  const title = `${pending.length} ${pending.length > 1 ? 'mudanças pendentes' : 'mudança pendente'}`;

  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-md border border-mark-changed-border bg-mark-changed-bg px-4 py-3"
    >
      <span aria-hidden className="size-2 flex-none rounded-full bg-mark-changed" />
      <div className="flex-1">
        <p className="text-[13.5px] font-semibold">{title}</p>
        <p className="text-[12.5px] text-pending-text">
          {pending.join(' ')} As mudanças valem na próxima vez que o jogo ligar. Um único ligar ou
          reiniciar aplica tudo.
        </p>
      </div>
      <Link to="/" className="rounded-xs text-[13px] font-medium text-pending-action">
        Ver no Painel
      </Link>
    </div>
  );
}
