import type { InstalledMod, ModWarning } from '@dz/shared';
import { Link } from '@tanstack/react-router';

import { useIsOperator } from '@/features/auth';
import { ExternalLinkIcon, LockIcon, TriangleMarkIcon } from '@/shared/ui/icons';

import { steamItemUrl } from '../utils/steam';
import { describeWarning } from '../utils/warnings';

import { ModPreview } from './ModPreview';
import { ModStatus } from './ModStatus';

interface ModCardProps {
  mod: InstalledMod;
  warnings: readonly ModWarning[];
  onRemove: (mod: InstalledMod) => void;
  // The row opens the details of the mod.
  onOpen: (mod: InstalledMod) => void;
}

export function Chips({ label, items }: { label: string; items: readonly string[] }) {
  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      <span className="text-text-muted">{label}</span>
      {items.map((item) => (
        <span key={item} className="rounded-[5px] bg-surface-3 px-[7px] py-0.5 font-mono">
          {item}
        </span>
      ))}
    </div>
  );
}

function WorkshopLink({ workshopId, title }: { workshopId: string; title: string }) {
  const url = steamItemUrl(workshopId);
  if (!url) return <span>{workshopId}</span>;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir ${title} na Steam Workshop (${workshopId}), em outra aba`}
      className="inline-flex items-center gap-1 rounded-xs hover:text-text hover:underline"
    >
      {workshopId}
      <ExternalLinkIcon />
    </a>
  );
}

function RemoveAction({
  mod,
  onRemove,
}: {
  mod: InstalledMod;
  onRemove: (mod: InstalledMod) => void;
}) {
  const readOnly = useIsOperator();
  // The Operador only reads the list: removing is the Administrador's.
  if (readOnly) return null;

  if (mod.pending) {
    return (
      <p className="max-w-[180px] text-right text-xs leading-normal text-text-muted">
        Há uma mudança deste mod esperando. Veja em{' '}
        <Link to="/" className="rounded-xs text-pending-action underline">
          Mudanças pendentes
        </Link>
        .
      </p>
    );
  }

  // The lock only warns: the dialog still checks, and explains how to free the map.
  if (mod.mapInUse.length > 0) {
    return (
      <button
        type="button"
        aria-label={`Mapa em uso: ${mod.title} não pode ser removido`}
        onClick={() => {
          onRemove(mod);
        }}
        className="flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1.5 text-[12.5px] font-medium text-text-muted hover:text-text"
      >
        <LockIcon size={12} />
        Mapa em uso
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-label={`Remover ${mod.title}`}
      onClick={() => {
        onRemove(mod);
      }}
      className="cursor-pointer rounded-sm px-2.5 py-1.5 text-[13px] font-medium text-state-fault-fg hover:bg-danger/10"
    >
      Remover
    </button>
  );
}

// One installed mod: who it is, what it brings, whether it loaded, and the way to remove it.
export function ModCard({ mod, warnings, onRemove, onOpen }: ModCardProps) {
  return (
    <li className="relative grid grid-cols-[40px_minmax(0,1fr)_190px_150px] items-start gap-4 border-b border-divider px-4 py-3 last:border-b-0 [[data-density=compact]_&]:py-2">
      <ModPreview key={mod.previewUrl ?? 'none'} title={mod.title} previewUrl={mod.previewUrl} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div>
          <p className="text-sm font-medium">
            {/* The button reaches the whole row, so a click anywhere opens the details; the link
                and the actions sit above it. */}
            <button
              type="button"
              onClick={() => {
                onOpen(mod);
              }}
              className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:shadow-none focus-visible:after:[box-shadow:inset_0_0_0_2px_var(--dz-text)]"
            >
              {mod.title}
            </button>
          </p>
          <p className="relative z-10 w-fit font-mono text-xs text-text-muted">
            <WorkshopLink workshopId={mod.workshopId} title={mod.title} />
          </p>
        </div>
        <Chips label="Mod IDs" items={mod.modIds} />
        <Chips label="Mapas" items={mod.maps} />
        {warnings.length > 0 && (
          <ul aria-label={`Avisos de ${mod.title}`} className="flex flex-col gap-1">
            {warnings.map((warning) => (
              <li
                key={`${warning.code}-${warning.modId}`}
                className="flex items-start gap-1.5 text-xs leading-normal text-text-soft"
              >
                <TriangleMarkIcon className="mt-0.5 flex-none text-state-transition-fg" />
                {describeWarning(warning)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ModStatus status={mod.status} pending={mod.pending} updateAvailable={mod.updateAvailable} />
      <div className="relative z-10 justify-self-end">
        <RemoveAction mod={mod} onRemove={onRemove} />
      </div>
    </li>
  );
}
